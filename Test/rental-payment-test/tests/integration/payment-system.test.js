import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { processPayment } from '../../src/services/paymentService.js';
import Landlord from '../../src/config/landlord.js';
import Tenant from '../../src/config/tenant.js';
import Property from '../../src/config/property.js';
import Invoice from '../../src/config/invoice.js';
import PaymentTransaction from '../../src/config/paymentTransaction.js';
import SubscriptionPlan from '../../src/config/subscriptionPlan.js';

// Set a global timeout for long-running database operations
jest.setTimeout(30000);

let mongoServer;
let testLandlord;
let testTenant;
let testProperty; 

// --- Model Definition Fix ---
// Define ResolutionCase with a minimal schema needed for the test to query it.
// This ensures the model is available before 'beforeAll' runs.
const resolutionCaseSchema = new mongoose.Schema({
  paymentTransaction: { type: mongoose.Schema.Types.ObjectId, required: true },
  // Other potential fields are omitted for simplicity in testing the creation flow
});
const ResolutionCase = mongoose.model('ResolutionCase', resolutionCaseSchema, 'resolutioncases'); 
// --- End Model Definition Fix ---


beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  const mongoUri = mongoServer.getUri();
  await mongoose.connect(mongoUri);
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongoServer.stop();
});

beforeEach(async () => {
  // Clear all collections for a fresh state before each test
  await Promise.all([
    Landlord.deleteMany({}),
    Tenant.deleteMany({}),
    Property.deleteMany({}),
    Invoice.deleteMany({}),
    PaymentTransaction.deleteMany({}),
    SubscriptionPlan.deleteMany({}),
    ResolutionCase.deleteMany({}) // Also clear resolution cases
  ]);

  // Create test subscription plan
  const plan = await SubscriptionPlan.create({
    name: "Test Plan",
    price: 99,
    maxTenants: 100,
    maxProperties: 50
  });

  // Create test landlord
  testLandlord = await Landlord.create({
    name: "Test Landlord",
    email: "landlord@test.com",
    password: "password123",
    phone: "254700000000",
    company: "Test Properties",
    plan: plan._id,
    paymentChannels: [{
      provider: "MPESA",
      details: { shortcode: "123456" },
      isDefault: true,
      isVerified: true
    }],
    subscription: {
      status: "active",
      currentPeriodStart: new Date(),
      currentPeriodEnd: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)
    }
  });

  // Create test property and assign to the global 'testProperty' variable
  testProperty = await Property.create({
    title: "Test Apartment",
    address: {
      street: "Test Street",
      city: "Nairobi"
    },
    rentAmount: 15000,
    landlord: testLandlord._id,
    bedrooms: 2,
    bathrooms: 1
  });

  // Create test tenant
  testTenant = await Tenant.create({
    name: "John Doe",
    email: "john@test.com",
    phone: "254712345678",
    houseNumber: "A101",
    monthlyRent: 15000,
    landlord: testLandlord._id,
    property: testProperty._id,
    status: "active"
  });

  // Create test invoice
  await Invoice.create({
    tenant: testTenant._id,
    landlord: testLandlord._id,
    property: testProperty._id,
    amount: 15000,
    invoiceNumber: `INV-${Date.now()}`,
    dueDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    status: "UNPAID"
  });
});

describe('Payment System Full Integration Tests', () => {

  // --- Basic Setup Checks ---

  test('0. MongoDB connection should be established', () => {
    // 1 means connected
    expect(mongoose.connection.readyState).toBe(1); 
  });

  test('0. Should validate basic payment structure', () => {
    const payment = {
      provider: "MPESA",
      transId: "MPE123456789",
      amount: 15000,
      accountRef: "A101",
      phone: "254712345678"
    };

    expect(payment.provider).toBe("MPESA");
    expect(payment.amount).toBe(15000);
    expect(typeof payment.transId).toBe("string");
  });

  // --- Detailed Integration Flow Tests ---

  test('1. Direct match payment processing (A101)', async () => {
    const paymentData = {
      provider: "MPESA",
      transId: `MPESA${Date.now()}1`,
      account: "123456",
      accountRef: "A101", // Direct match to house number
      phone: "254712345678",
      amount: 15000,
      raw: { test: "data" }
    };

    const result = await processPayment(paymentData);
    
    expect(result.status).toBe('applied');
    expect(result.applied).toBeGreaterThan(0);
    
    const paymentTx = await PaymentTransaction.findOne({ 
      providerTransactionId: paymentData.transId 
    });
    expect(paymentTx).toBeTruthy();
    expect(paymentTx.status).toBe('APPLIED');
  });

  test('2. Fuzzy matching payment processing (A1O1)', async () => {
    const paymentData = {
      provider: "MPESA",
      transId: `MPESA${Date.now()}2`,
      account: "123456",
      accountRef: "A1O1", // Similar to A101 (fuzzy match)
      phone: "254712345678",
      amount: 15000,
      raw: { test: "data" }
    };

    const result = await processPayment(paymentData);
    // The result depends on the fuzzy logic implementation, but should resolve or require manual help.
    expect(['applied', 'needs_manual_resolution']).toContain(result.status);
  });

  test('3. Phone number matching (fallback)', async () => {
    const paymentData = {
      provider: "MPESA", 
      transId: `MPESA${Date.now()}3`,
      account: "123456",
      accountRef: "UNKNOWN123", // Unknown reference
      phone: "254712345678", // Known phone
      amount: 15000,
      raw: { test: "data" }
    };

    const result = await processPayment(paymentData);
    expect(result.status).toBe('applied');
  });

  test('4. Unapplied payment creates resolution case', async () => {
    const paymentData = {
      provider: "MPESA",
      transId: `MPESA${Date.now()}4`,
      account: "123456", 
      accountRef: "UNKNOWN999", // No match
      phone: "254799999999", // Unknown phone
      amount: 15000,
      raw: { test: "data" }
    };

    const result = await processPayment(paymentData);
    expect(result.status).toBe('needs_manual_resolution');
    
    // Verify resolution case was created and contains the transaction ID
    const resolutionCase = await ResolutionCase.findOne({
      paymentTransaction: result.transactionId
    });
    expect(resolutionCase).toBeTruthy();
    expect(resolutionCase.paymentTransaction.toString()).toBe(result.transactionId);
  });

  test('5. Idempotency - duplicate payment detection', async () => {
    const paymentData = {
      provider: "MPESA",
      transId: "DUPLICATE123", // Fixed ID for idempotency test
      account: "123456",
      accountRef: "A101",
      phone: "254712345678", 
      amount: 15000,
      raw: { test: "data" }
    };

    // Process first time
    const result1 = await processPayment(paymentData);
    expect(result1.status).toBe('applied');

    // Process second time (should be idempotent)
    const result2 = await processPayment(paymentData);
    expect(result2.status).toBe('already_processed');
  });

  test('6. Partial payment application (10000)', async () => {
    const paymentData = {
      provider: "MPESA",
      transId: `MPESA${Date.now()}6`,
      account: "123456",
      accountRef: "A101",
      phone: "254712345678",
      amount: 10000, // Less than invoice amount (15000)
      raw: { test: "data" }
    };

    const result = await processPayment(paymentData);
    expect(result.status).toBe('applied');
    expect(result.applied).toBe(10000);
    
    // Verify invoice status is PARTIAL
    const invoice = await Invoice.findOne({ tenant: testTenant._id });
    expect(invoice.status).toBe('PARTIAL');
  });

  test('7. Overpayment creates credit (20000)', async () => {
    // Reset invoice for a fresh overpayment test
    await Invoice.deleteMany({});
    await Invoice.create({
      tenant: testTenant._id,
      landlord: testLandlord._id,
      property: testProperty._id,
      amount: 15000,
      invoiceNumber: `INV-${Date.now()}over`,
      dueDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      status: "UNPAID"
    });
    
    const paymentData = {
      provider: "MPESA", 
      transId: `MPESA${Date.now()}7`,
      account: "123456",
      accountRef: "A101",
      phone: "254712345678",
      amount: 20000, // More than invoice amount (15000)
      raw: { test: "data" }
    };

    const result = await processPayment(paymentData);
    expect(result.status).toBe('applied');
    expect(result.applied).toBe(15000);
    expect(result.credited).toBe(5000); 
    
    const updatedTenant = await Tenant.findById(testTenant._id);
    expect(updatedTenant.credits.some(c => c.amount === 5000)).toBe(true);
  });
});
