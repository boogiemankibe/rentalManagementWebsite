// tests/paymentService.test.js
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import sinon from 'sinon';
import { processPayment } from '../src/paymentService.js';
import Tenant from '../config/tenant.js';
import Invoice from '../config/invoice.js';
import PaymentTransaction from '../config/paymentTransaction.js';
import ResolutionCase from '../config/resolutionCase.js';
import Landlord from '../config/landlord.js';
import Property from '../config/property.js';
import { PaymentResolutionEngine } from '../src/paymentResolutionEngine.js';
import { getTenantBalance, clearBalanceCache } from '../src/tenantBalance.js';
import { paymentMetrics } from '../src/utils/metrics.js';
import { paymentCircuitBreaker } from '../src/utils/circuitBreaker.js';

process.env.NODE_ENV = 'test';
let mongoServer;

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create({ binary: { version: '7.0.14' } });
  await mongoose.connect(mongoServer.getUri());
}, 60000);

afterAll(async () => {
  if (mongoServer) await mongoServer.stop();
  await mongoose.disconnect();
});

afterEach(async () => {
  const collections = mongoose.connection.collections;
  for (const key in collections) await collections[key].deleteMany({});
  clearBalanceCache();
  sinon.restore();
  paymentMetrics.reset();
});

describe('processPayment - FULL COVERAGE', () => {
  let landlord, tenant, property, invoice1, invoice2;

  beforeEach(async () => {
    landlord = await Landlord.create({
      name: 'Test Landlord', email: 'l@ex.com', password: 'hash', phone: '254700000000',
      paymentChannels: [{ provider: 'MPESA', details: { shortcode: '123456' } }]
    });
    property = await Property.create({ title: 'Prop', rentAmount: 5000, landlord: landlord._id });
    tenant = await Tenant.create({
      name: 'Test Tenant', email: 't@ex.com', phone: '254711111111', houseNumber: 'A1',
      monthlyRent: 5000, landlord: landlord._id, property: property._id,
      balance: 0, credits: [], statistics: { totalPaid: 0, onTimePayments: 0, latePayments: 0 }
    });
    invoice1 = await Invoice.create({
      tenant: tenant._id, landlord: landlord._id, property: property._id,
      amount: 5000, dueDate: new Date(), invoiceNumber: 'INV1', paidAmount: 0, status: 'UNPAID'
    });
    invoice2 = await Invoice.create({
      tenant: tenant._id, landlord: landlord._id, property: property._id,
      amount: 5000, dueDate: new Date(Date.now() + 86400000), invoiceNumber: 'INV2', paidAmount: 0, status: 'UNPAID'
    });
  });

  // === ORIGINAL TESTS (UPDATED FOR NEW STRUCTURE) ===
  
  test('Simulation 1: Matched payment applies to multiple invoices (partial on second)', async () => {
    const normalized = {
      provider: 'MPESA',
      transId: 'TX1',
      amount: 7000,
      accountRef: 'A1',
      account: '123456', // Matches landlord payment channel
      phone: '254711111111',
      raw: {}
    };

    const result = await processPayment(normalized);
    expect(result.status).toBe('applied');
    expect(result.applied).toBe(7000);
    expect(result.credited).toBe(0);

    const tx = await PaymentTransaction.findOne({ providerTransactionId: 'TX1' });
    expect(tx.status).toBe('APPLIED');
    expect(tx.landlord.toString()).toBe(landlord._id.toString());

    const updatedInv1 = await Invoice.findById(invoice1._id);
    expect(updatedInv1.paidAmount).toBe(5000);
    expect(updatedInv1.status).toBe('PAID');

    const updatedInv2 = await Invoice.findById(invoice2._id);
    expect(updatedInv2.paidAmount).toBe(2000);
    expect(updatedInv2.status).toBe('PARTIAL');

    const updatedTenant = await Tenant.findById(tenant._id);
    expect(updatedTenant.balance).toBe(3000);
    expect(updatedTenant.statistics.totalPaid).toBe(7000);
  });

  test('Simulation 2: Unapplied payment triggers resolution case (failed auto-resolve)', async () => {
    sinon.stub(PaymentResolutionEngine.prototype, 'smartResolvePayment').resolves({
      status: 'needs_manual_review',
      attempts: []
    });

    const normalized = {
      provider: 'MPESA',
      transId: 'TX2',
      amount: 1000,
      accountRef: 'UNKNOWN',
      account: '123456',
      phone: '254722222222',
      raw: {}
    };

    const result = await processPayment(normalized);
    expect(result.status).toBe('needs_manual_resolution');

    const tx = await PaymentTransaction.findOne({ providerTransactionId: 'TX2' });
    expect(tx.status).toBe('UNAPPLIED');
    expect(tx.landlord.toString()).toBe(landlord._id.toString());

    const caseDoc = await ResolutionCase.findOne({ paymentTransaction: tx._id });
    expect(caseDoc).toBeDefined();
    expect(caseDoc.priority).toBe('medium');
    expect(caseDoc.sla.dueAt).toBeDefined();
  });

  test('Simulation 3: Idempotency - Duplicate transaction skipped', async () => {
    const normalized = {
      provider: 'MPESA',
      transId: 'TX3',
      amount: 100,
      accountRef: 'A1',
      account: '123456',
      phone: '254711111111',
      raw: {}
    };

    await processPayment(normalized);
    const result = await processPayment(normalized);
    expect(result.status).toBe('already_processed');
  });

  test('Simulation 4: Invalid input throws error', async () => {
    const invalid = {
      provider: 'MPESA',
      transId: 'TX4',
      amount: -100,
      accountRef: 'A1',
      account: '123456',
      phone: '254711111111',
      raw: {}
    };

    await expect(processPayment(invalid)).rejects.toThrow(/Invalid payment data/);
  });

  test('Simulation 5: Excess payment credits tenant and updates stats', async () => {
    const normalized = {
      provider: 'MPESA',
      transId: 'TX5',
      amount: 12000,
      accountRef: 'A1',
      account: '123456',
      phone: '254711111111',
      raw: {}
    };

    const result = await processPayment(normalized);
    expect(result.status).toBe('applied');
    expect(result.applied).toBe(10000);
    expect(result.credited).toBe(2000);

    const updatedInv1 = await Invoice.findById(invoice1._id);
    expect(updatedInv1.status).toBe('PAID');

    const updatedInv2 = await Invoice.findById(invoice2._id);
    expect(updatedInv2.status).toBe('PAID');

    const updatedTenant = await Tenant.findById(tenant._id);
    expect(updatedTenant.credits.length).toBe(1);
    expect(updatedTenant.credits[0].amount).toBe(2000);
    expect(updatedTenant.balance).toBe(-2000);
    expect(updatedTenant.statistics.totalPaid).toBe(10000);
  });

  // === NEW CRITICAL TESTS ===

  test('Simulation 11: Transaction Rollback on Mid-Process Failure', async () => {
    // Create payment that will fail after partial processing
    const normalized = {
      provider: 'MPESA',
      transId: 'TX11',
      amount: 5000,
      accountRef: 'A1',
      account: '123456',
      phone: '254711111111',
      raw: {}
    };

    // Mock invoice save to fail on second call
    let saveCallCount = 0;
    const originalSave = Invoice.prototype.save;
    Invoice.prototype.save = function() {
      saveCallCount++;
      if (saveCallCount === 2) {
        throw new Error('Simulated database failure');
      }
      return originalSave.call(this);
    };

    await expect(processPayment(normalized)).rejects.toThrow();

    // Verify complete rollback
    const invoice = await Invoice.findOne({ invoiceNumber: 'INV1' });
    expect(invoice.paidAmount).toBe(0); // Should not be updated
    
    const tx = await PaymentTransaction.findOne({ providerTransactionId: 'TX11' });
    expect(tx).toBeNull(); // Transaction should not exist

    Invoice.prototype.save = originalSave;
  });

  test('Simulation 12: Credit Application Before Payment', async () => {
    // Setup tenant with existing credit
    tenant.balance = -3000;
    tenant.credits = [{ 
      amount: 3000, 
      date: new Date(), 
      description: 'Test credit',
      source: 'payment'
    }];
    await tenant.save();

    const normalized = {
      provider: 'MPESA',
      transId: 'TX12',
      amount: 7000,
      accountRef: 'A1',
      account: '123456',
      phone: '254711111111',
      raw: {}
    };

    await processPayment(normalized);

    const updatedTenant = await Tenant.findById(tenant._id);
    expect(updatedTenant.balance).toBe(4000); // 7000 - 3000 credit = 4000 owed
    
    const updatedInv1 = await Invoice.findById(invoice1._id);
    expect(updatedInv1.paidAmount).toBe(5000); // Full payment after credit
    
    const updatedInv2 = await Invoice.findById(invoice2._id);
    expect(updatedInv2.paidAmount).toBe(2000); // Partial payment
  });

  test('Simulation 13: Balance Cache Functionality', async () => {
    const normalized = {
      provider: 'MPESA',
      transId: 'TX13',
      amount: 5000,
      accountRef: 'A1',
      account: '123456',
      phone: '254711111111',
      raw: {}
    };

    // First call - should calculate
    const balance1 = await getTenantBalance(tenant._id);
    
    // Second call - should use cache
    const balance2 = await getTenantBalance(tenant._id);
    
    expect(balance1).toBe(balance2);
    
    // Process payment to invalidate cache
    await processPayment(normalized);
    
    // Force recalc - should get new balance
    const balance3 = await getTenantBalance(tenant._id, true);
    expect(balance3).not.toBe(balance1);
  });

  test('Simulation 14: Unmatched Landlord Handling', async () => {
    const normalized = {
      provider: 'MPESA',
      transId: 'TX14',
      amount: 5000,
      accountRef: 'A1',
      account: '999999', // Non-existent landlord shortcode
      phone: '254711111111',
      raw: {}
    };

    const result = await processPayment(normalized);
    expect(result.status).toBe('unmatched_landlord');
  });

  test('Simulation 15: Multiple Payment Methods Resolution', async () => {
    // Test different payment providers
    const providers = ['MPESA', 'BANK', 'EQUITY'];
    
    for (const provider of providers) {
      const normalized = {
        provider: provider,
        transId: `TX15_${provider}`,
        amount: 5000,
        accountRef: 'A1',
        account: '123456',
        phone: '254711111111',
        raw: {}
      };

      const result = await processPayment(normalized);
      expect(result.status).toBe('applied');
      
      const tx = await PaymentTransaction.findOne({ providerTransactionId: `TX15_${provider}` });
      expect(tx.provider).toBe(provider);
    }
  });

  test('Simulation 11: Circuit Breaker Opens on Failures', async () => {
    sinon.stub(Invoice.prototype, 'save').rejects(new Error('DB down'));
    try { await processPayment({ transId: 'TX11', amount: 100, account: '123456', accountRef: 'A1' }); } catch {}
    try { await processPayment({ transId: 'TX11b', amount: 100, account: '123456', accountRef: 'A1' }); } catch {}
    const err = await processPayment({ transId: 'TX11c', amount: 100, account: '123456', accountRef: 'A1' }).catch(e => e);
    expect(err.message).toContain('Circuit breaker is open');
  });

  test('Simulation 12: Metrics Track Processing Time', async () => {
    await processPayment({ transId: 'TX12', amount: 5000, account: '123456', accountRef: 'A1' });
    const m = paymentMetrics.getMetrics();
    expect(m.paymentsProcessed).toBe(1);
    expect(m.averageProcessingTime).toBeGreaterThan(0);
  });

  test('Simulation 16: Complex Credit + Payment Scenario', async () => {
    // Setup: Tenant has credit AND partial invoice payment
    tenant.balance = -1500;
    tenant.credits = [{ amount: 1500, date: new Date(), description: 'Credit' }];
    await tenant.save();

    invoice1.paidAmount = 2000; // Already partially paid
    invoice1.status = 'PARTIAL';
    await invoice1.save();

    const normalized = {
      provider: 'MPESA',
      transId: 'TX16',
      amount: 6000,
      accountRef: 'A1',
      account: '123456',
      phone: '254711111111',
      raw: {}
    };

    await processPayment(normalized);

    const updatedTenant = await Tenant.findById(tenant._id);
    const updatedInv1 = await Invoice.findById(invoice1._id);
    const updatedInv2 = await Invoice.findById(invoice2._id);

    // Credit (1500) + Payment (6000) = 7500 total
    // INV1: 5000 - 2000 already paid = 3000 owed → paid fully
    // INV2: 5000 owed → 4500 paid (7500 - 3000 = 4500)
    expect(updatedInv1.paidAmount).toBe(5000);
    expect(updatedInv1.status).toBe('PAID');
    expect(updatedInv2.paidAmount).toBe(4500);
    expect(updatedInv2.status).toBe('PARTIAL');
    expect(updatedTenant.balance).toBe(500); // 500 still owed on INV2
  });
});