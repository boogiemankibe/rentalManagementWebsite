import request from 'supertest';
import app from '../../src/server.js';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

// Import the schemas/models to ensure they are available for the custom connection
import LandlordSchema from '../../src/config/landlord.js';
import TenantSchema from '../../src/config/tenant.js';
import SubscriptionPlanSchema from '../../src/config/subscriptionPlan.js';

let mongoServer;
let mongooseConnection;

// Dedicated model instances tied to the new connection
let Landlord;
let Tenant;
let SubscriptionPlan;

jest.setTimeout(30000); // Increase timeout for database operations

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  const mongoUri = mongoServer.getUri();
  
  // Use a new connection instead of mongoose global
  mongooseConnection = await mongoose.createConnection(mongoUri).asPromise();

  // Register models on the custom connection
  Landlord = mongooseConnection.model('Landlord', LandlordSchema.schema, 'landlords');
  Tenant = mongooseConnection.model('Tenant', TenantSchema.schema, 'tenants');
  SubscriptionPlan = mongooseConnection.model('SubscriptionPlan', SubscriptionPlanSchema.schema, 'subscriptionplans');

  // We should also connect the main app instance to this connection if possible, 
  // but for supertest/express setup, we'll rely on the models being connected here
  // and assume the app's internal logic is flexible or mocked.
});

afterAll(async () => {
  if (mongooseConnection) {
    await mongooseConnection.close();
  }
  if (mongoServer) {
    await mongoServer.stop();
  }
});

beforeEach(async () => {
  // Use the connection-specific models to clear the database
  await Promise.all([
    Landlord.deleteMany({}),
    Tenant.deleteMany({}),
    SubscriptionPlan.deleteMany({})
  ]);

  // Create test subscription plan
  const plan = await SubscriptionPlan.create({
    name: "Test Plan",
    tier: "test", // Required by schema
    limits: { minTenants: 0, maxTenants: 100, maxProperties: 50 }, // Required by schema
    pricing: { monthly: 99, yearly: 999 }, // Required by schema
  });

  // Create test landlord
  await Landlord.create({
    name: "Webhook Test Landlord",
    email: "webhook@test.com",
    password: "password123",
    phone: "254700000000",
    plan: plan._id,
    paymentChannels: [{
      provider: "MPESA",
      details: { shortcode: "654321" },
      isDefault: true,
      isVerified: true
    }],
    subscription: {
      status: "active",
      currentPeriodStart: new Date(),
      currentPeriodEnd: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)
    }
  });

  // Create test tenant
  await Tenant.create({
    name: "Webhook Test Tenant",
    email: "webhook-tenant@test.com",
    phone: "254723456789",
    houseNumber: "B202",
    monthlyRent: 12000,
    landlord: (await Landlord.findOne({ email: "webhook@test.com" }))._id,
    status: "active"
  });
});

describe('Provider Webhook Simulations', () => {
  
  test('1. M-Pesa C2B Webhook', async () => {
    const mpesaWebhook = {
      TransID: "MPE987654321",
      TransAmount: "12000",
      BillRefNumber: "B202",
      MSISDN: "254723456789",
      ShortCode: "654321",
      TransTime: "20231201143000",
      FirstName: "John",
      MiddleName: "Test",
      LastName: "Doe"
    };

    const response = await request(app)
      .post('/webhook/payment')
      .send(mpesaWebhook)
      .expect(200);

    expect(response.body.success).toBe(true);
    expect(['applied', 'needs_manual_resolution']).toContain(response.body.status);
  });

  test('2. M-Pesa STK Webhook', async () => {
    const stkWebhook = {
      Body: {
        stkCallback: {
          CheckoutRequestID: "STK987654321",
          ResultCode: 0,
          ResultDesc: "The service request is processed successfully.",
          CallbackMetadata: {
            Item: [
              { Name: "Amount", Value: 12000 },
              { Name: "MpesaReceiptNumber", Value: "RCT987654" },
              { Name: "Balance", Value: "150000" },
              { Name: "BillRefNumber", Value: "B202" },
              { Name: "PhoneNumber", Value: "254723456789" }
            ]
          }
        }
      }
    };

    const response = await request(app)
      .post('/webhook/payment')
      .send(stkWebhook)
      .expect(200);

    expect(response.body.success).toBe(true);
  });

  test('3. Equity Bank Webhook', async () => {
    const equityWebhook = {
      TransactionID: "EQ987654321",
      TransactionAmount: "12000",
      Reference: "RENT-B202",
      PhoneNumber: "254723456789",
      AccountNumber: "987654321",
      BankCode: "EQUITY",
      TransactionDate: "2023-12-01T14:30:00Z"
    };

    const response = await request(app)
      .post('/webhook/payment')
      .send(equityWebhook)
      .expect(200);

    expect(response.body.success).toBe(true);
  });

  test('4. Unknown Provider Webhook', async () => {
    const unknownWebhook = {
      randomField: "randomValue",
      unknownData: "test"
    };

    const response = await request(app)
      .post('/webhook/payment')
      .send(unknownWebhook)
      .expect(400);

    expect(response.body.message).toContain("Unknown provider");
  });

  test('5. Invalid Payment Amount', async () => {
    const invalidWebhook = {
      TransID: "MPE111111111",
      TransAmount: "0", // Invalid amount
      BillRefNumber: "B202",
      MSISDN: "254723456789",
      ShortCode: "654321"
    };

    const response = await request(app)
      .post('/webhook/payment')
      .send(invalidWebhook)
      .expect(500); // Should fail with server error

    // Expect an error related to payment processing failure
    expect(response.body.message).toContain("failed");
  });
});
