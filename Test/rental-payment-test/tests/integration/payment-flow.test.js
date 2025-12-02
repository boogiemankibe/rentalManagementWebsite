import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { processPayment } from '../../src/services/paymentService.js';
import { PaymentResolutionEngine } from '../../src/services/paymentResolutionEngine.js';
import Landlord from '../../src/config/landlord.js';
import Tenant from '../../src/config/tenant.js';
import Property from '../../src/config/property.js';
import Invoice from '../../src/config/invoice.js';
import PaymentTransaction from '../../src/config/paymentTransaction.js';
import SubscriptionPlan from '../../src/config/subscriptionPlan.js';

// Increase timeout for integration tests since MongoDB setup can take time
jest.setTimeout(30000);

let mongoServer;
let testLandlord;
let testTenant;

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
  // Clear all collections to ensure test isolation
  await Promise.all([
    Landlord.deleteMany({}),
    Tenant.deleteMany({}),
    Property.deleteMany({}),
    Invoice.deleteMany({}),
    PaymentTransaction.deleteMany({}),
    SubscriptionPlan.deleteMany({})
  ]);

  // --- SETUP MOCK DATA ---

  // 1. Create test subscription plan
  const plan = await SubscriptionPlan.create({
    name: "Test Plan",
    price: 99,
    maxTenants: 100,
    maxProperties: 50
  });

  // 2. Create test landlord (needed for payment channel lookup)
  testLandlord = await Landlord.create({
    name: "Test Landlord",
    email: "landlord@test.com",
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

  // 3. Create test property
  const testProperty = await Property.create({
    title: "Test Apartment",
    address: { street: "Test Street", city: "Nairobi" },
    rentAmount: 15000,
    landlord: testLandlord._id,
    bedrooms: 2,
    bathrooms: 1
  });

  // 4. Create test tenant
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

  // 5. Create test invoice (the debt the payment will clear)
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

describe('Payment Flow Integration Tests', () => {
  // --- Basic Connection and Structure Tests (from first snippet) ---

  test('0. Should connect to MongoDB successfully', () => {
    // 1 means connected
    expect(mongoose.connection.readyState).toBe(1); 
  });

  test('0. Should handle basic payment data structure', () => {
    const paymentData = {
      provider: "MPESA",
      transId: "TEST123",
      amount: 15000,
      accountRef: "A101",
      phone: "254712345678"
    };

    expect(paymentData).toHaveProperty('provider');
    expect(paymentData).toHaveProperty('amount');
    expect(paymentData.amount).toBeGreaterThan(0);
  });

  // --- Core Payment Service Flow Tests (from second snippet) ---

  test('1. Complete payment processing flow: Direct match and invoice update', async () => {
    const paymentData = {
      provider: "MPESA",
      transId: `MPESA${Date.now()}`,
      account: "123456", // Landlord's shortcode
      accountRef: "A101", // Direct match to house number
      phone: "254712345678",
      amount: 15000,
      raw: { test: "data" }
    };

    const result = await processPayment(paymentData);
    
    // Check results object
    expect(result.status).toBe('applied');
    expect(result.applied).toBeGreaterThan(0);
    
    // Verify payment transaction was created and linked
    const paymentTx = await PaymentTransaction.findOne({ 
      providerTransactionId: paymentData.transId 
    });
    expect(paymentTx).toBeTruthy();
    expect(paymentTx.status).toBe('APPLIED');
    // Ensure the transaction is correctly linked to the tenant
    expect(paymentTx.tenant.toString()).toBe(testTenant._id.toString());

    // Verify invoice was updated
    const invoice = await Invoice.findOne({ tenant: testTenant._id });
    expect(invoice.status).toBe('PAID');
  });

  test('2. Payment resolution engine integration: Successful identification', async () => {
    // This test ensures the PaymentResolutionEngine can successfully find the tenant 
    // based on the payment details against the mock data created in beforeEach.
    const resolutionEngine = new PaymentResolutionEngine();
    
    const resolutionResult = await resolutionEngine.smartResolvePayment(
      {
        originalAccountRef: "A101", // House number
        phone: "254712345678",
        amount: 15000
      },
      testLandlord._id
    );

    // The status should be 'resolved' with a high confidence match
    expect(resolutionResult.status).toBe('resolved');
    expect(resolutionResult.tenant.houseNumber).toBe('A101');
    expect(resolutionResult.confidence).toBeGreaterThan(0.9);
  });
});
