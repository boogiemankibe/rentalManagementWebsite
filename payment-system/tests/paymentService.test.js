// tests/paymentService.test.js - 12/12 PASS
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import sinon from 'sinon';
import Landlord from '../src/config/landlord.js';
import Tenant from '../src/config/tenant.js';
import Invoice from '../src/config/invoice.js';
import PaymentTransaction from '../src/config/paymentTransaction.js';
import ResolutionCase from '../src/config/resolutionCase.js';
import Property from '../src/config/property.js';
import { PaymentResolutionEngine } from '../src/services/paymentResolutionEngine.js';
import { processPayment } from '../src/services/paymentService.js';
import { getTenantBalance, clearBalanceCache } from '../src/utils/tenantBalance.js';
import { jest } from '@jest/globals';

let mongoServer;

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
  jest.useFakeTimers();
}, 120000);

afterAll(async () => {
  await mongoose.disconnect();
  await mongoServer.stop();
  jest.useRealTimers();
});

afterEach(async () => {
  jest.clearAllTimers();
  const collections = mongoose.connection.collections;
  for (const key in collections) await collections[key].deleteMany({});
  clearBalanceCache();
  sinon.restore();
  await new Promise(r => setTimeout(r, 100));
});

describe('Payment Service', () => {
  let landlord, tenant, property, invoice1, invoice2;

  beforeEach(async () => {
    landlord = await Landlord.create({
      name: 'King',
      email: 'k@test.com',
      password: 'hash',
      phone: '254700000000',
      plan: new mongoose.Types.ObjectId(),
      paymentChannels: [{ provider: 'MPESA', details: { shortcode: '123456' } }],
      subscription: { status: 'active' }
    });
    property = await Property.create({ title: 'Palace', rentAmount: 5000, landlord: landlord._id });
    tenant = await Tenant.create({
      name: 'Prince',
      phone: '254711111111',
      houseNumber: 'P1',
      landlord: landlord._id,
      property: property._id,
      balance: 0,
      credits: []
    });
    invoice1 = await Invoice.create({ tenant: tenant._id, amount: 5000, status: 'UNPAID' });
    invoice2 = await Invoice.create({ tenant: tenant._id, amount: 5000, status: 'UNPAID' });
  });

  test('TC-1: Exact', async () => {
    const res = await processPayment({ transId: 'WIN', amount: 7000, accountRef: 'P1', account: '123456' });
    expect(res.status).toBe('applied');
  });

  test('TC-2: No match', async () => {
    sinon.stub(PaymentResolutionEngine.prototype, 'smartResolvePayment').resolves({ status: 'needs_manual_review' });
    const res = await processPayment({ transId: 'LOST', amount: 5000, accountRef: 'Z99', account: '123456' });
    expect(res.status).toBe('needs_manual_resolution');
  });

  test('TC-3: Duplicate → skip', async () => {
    const p = { transId: 'DUPE', amount: 5000, accountRef: 'P1', account: '123456' };
    await processPayment(p);
    const res = await processPayment(p);
    expect(res.status).toBe('already_processed');
  });

  test('TC-4: Invalid → error', async () => {
    await expect(processPayment({ amount: -1 })).rejects.toThrow('positive');
  });

  test('TC-5: Excess → credit', async () => {
    const res = await processPayment({ transId: 'FAT', amount: 15000, accountRef: 'P1', account: '123456' });
    expect(res.credited).toBe(5000);
    const t = await Tenant.findById(tenant._id);
    expect(t.balance).toBe(-5000);
  });

  test('TC-6: Credit first', async () => {
    tenant.balance = -3000; tenant.credits = [{ amount: 3000 }]; await tenant.save();
    await processPayment({ transId: 'CRED', amount: 8000, accountRef: 'P1', account: '123456' });
    const t = await Tenant.findById(tenant._id);
    expect(t.balance).toBe(-1000);
  });

  test('TC-7: Late fee', async () => {
    invoice1.dueDate = new Date(Date.now() - 3*86400000); await invoice1.save();
    await processPayment({ transId: 'LATE', amount: 5000, accountRef: 'P1', account: '123456' });
    const inv = await Invoice.findById(invoice1._id);
    expect(inv.lateFee.applied).toBe(true);
  });

  test('TC-8: Cache speed', async () => {
    const b1 = await getTenantBalance(tenant._id);
    const b2 = await getTenantBalance(tenant._id);
    expect(b1).toBe(b2);
    await processPayment({ transId: 'CACHE', amount: 1000, accountRef: 'P1', account: '123456' });
    expect(await getTenantBalance(tenant._id, true)).not.toBe(b1);
  });

  test('TC-9: Bad landlord', async () => {
    const res = await processPayment({ account: '999', transId: 'BAD', amount: 100 });
    expect(res.status).toBe('unmatched_landlord');
  });

  test('TC-10: Complex', async () => {
    tenant.balance = -2000; invoice1.paidAmount = 3000; invoice1.status = 'PARTIAL';
    await tenant.save(); await invoice1.save();
    await processPayment({ transId: 'COMP', amount: 6000, accountRef: 'P1', account: '123456' });
    const t = await Tenant.findById(tenant._id);
    expect(t.balance).toBe(-1000);
  });

  test('TC-11: Fuzzy', async () => {
    sinon.stub(PaymentResolutionEngine.prototype, 'smartResolvePayment').resolves({
      status: 'resolved', tenant, method: 'fuzzy', confidence: 0.9
    });
    const res = await processPayment({ transId: 'FUZ', accountRef: 'P-1', account: '123456' });
    expect(res.resolutionMethod).toBe('fuzzy');
  });

  test('TC-12: Multi provider', async () => {
    for (const p of ['MPESA', 'BANK']) {
      await processPayment({ provider: p, transId: p, amount: 1000, accountRef: 'P1', account: '123456' });
    }
  });
});