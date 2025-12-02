import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { processPayment } from '../../src/services/paymentService.js';
import { detectProviderWithConfidence, providerRegistry, validateProviderPayload } from '../../src/utils/providerRegistry.js';
import Landlord from '../../src/config/landlord.js';
import Tenant from '../../src/config/tenant.js';
import Property from '../../src/config/property.js';
import Invoice from '../../src/config/invoice.js';
import SubscriptionPlan from '../../src/config/subscriptionPlan.js';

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
  // Clear collections
  await Promise.all([
    Landlord.deleteMany({}),
    Tenant.deleteMany({}),
    Property.deleteMany({}),
    Invoice.deleteMany({}),
    SubscriptionPlan.deleteMany({})
  ]);

  // Create test data
  const plan = await SubscriptionPlan.create({
    name: "Test Plan",
    price: 99,
    maxTenants: 100,
    maxProperties: 50
  });

  testLandlord = await Landlord.create({
    name: "Test Landlord",
    email: "landlord@test.com",
    password: "password123",
    phone: "254700000000",
    company: "Test Properties",
    plan: plan._id,
    paymentChannels: [
      {
        provider: "MPESA",
        details: { shortcode: "123456" },
        isDefault: true,
        isVerified: true
      },
      {
        provider: "EQUITY",
        details: { accountNumber: "123456789" },
        isDefault: false,
        isVerified: true
      }
    ],
    subscription: {
      status: "active",
      currentPeriodStart: new Date(),
      currentPeriodEnd: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)
    }
  });

  const property = await Property.create({
    title: "Test Apartment",
    address: { street: "Test Street", city: "Nairobi" },
    rentAmount: 15000,
    landlord: testLandlord._id,
    bedrooms: 2,
    bathrooms: 1
  });

  testTenant = await Tenant.create({
    name: "John Doe",
    email: "john@test.com",
    phone: "254712345678",
    houseNumber: "A101",
    monthlyRent: 15000,
    landlord: testLandlord._id,
    property: property._id,
    status: "active"
  });

  await Invoice.create({
    tenant: testTenant._id,
    landlord: testLandlord._id,
    property: property._id,
    amount: 15000,
    invoiceNumber: `INV-${Date.now()}`,
    dueDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    status: "UNPAID"
  });
});

describe('Multi-Provider Payment System', () => {
  
  test('1. M-Pesa C2B Payment Processing', async () => {
    const mpesaPayload = {
      TransID: "MPE123456789",
      TransAmount: "15000",
      BillRefNumber: "A101",
      MSISDN: "254712345678",
      ShortCode: "123456",
      TransTime: "20231201120000"
    };

    const provider = detectProviderWithConfidence(mpesaPayload);
    expect(provider).toBe("MPESA");
    
    const normalized = providerRegistry[provider](mpesaPayload);
    expect(normalized.provider).toBe("MPESA");
    expect(normalized.amount).toBe(15000);
    expect(normalized.accountRef).toBe("A101");

    const result = await processPayment(normalized);
    expect(result.status).toBe('applied');
  });

  test('2. M-Pesa STK Push Payment', async () => {
    const stkPayload = {
      stkCallback: {
        CheckoutRequestID: "STK123456789",
        CallbackMetadata: {
          Item: [
            { Name: "Amount", Value: 15000 },
            { Name: "BillRefNumber", Value: "A101" },
            { Name: "PhoneNumber", Value: "254712345678" }
          ]
        }
      },
      MerchantRequestID: "123456_789"
    };

    const provider = detectProviderWithConfidence(stkPayload);
    expect(provider).toBe("MPESA");
    
    const normalized = providerRegistry[provider](stkPayload);
    expect(normalized.provider).toBe("MPESA");
    expect(normalized.amount).toBe(15000);
  });

  test('3. Equity Bank Payment', async () => {
    const equityPayload = {
      TransactionID: "EQ123456789",
      TransactionAmount: "15000",
      Reference: "RENT-A101",
      PhoneNumber: "254712345678",
      AccountNumber: "123456789"
    };

    const provider = detectProviderWithConfidence(equityPayload);
    expect(provider).toBe("EQUITY");
    
    const normalized = providerRegistry[provider](equityPayload);
    expect(normalized.provider).toBe("EQUITY");
    expect(normalized.amount).toBe(15000);
    expect(normalized.accountRef).toBe("A101");
  });

  test('4. KCB Bank Payment', async () => {
    const kcbPayload = {
      TransactionID: "KCB123456789",
      TransactionAmount: "15000",
      Reference: "HOUSE A101",
      PhoneNumber: "254712345678",
      MerchantCode: "KCB123"
    };

    const provider = detectProviderWithConfidence(kcbPayload);
    expect(provider).toBe("KCB");
    
    const normalized = providerRegistry[provider](kcbPayload);
    expect(normalized.provider).toBe("KCB");
    expect(normalized.amount).toBe(15000);
  });

  test('5. Cooperative Bank Payment', async () => {
    const coopPayload = {
      TransactionID: "COOP123456789",
      TransactionAmount: "15000",
      Reference: "UNIT-A101",
      PhoneNumber: "254712345678",
      MerchantCode: "COOP123"
    };

    const provider = detectProviderWithConfidence(coopPayload);
    expect(provider).toBe("COOPERATIVE");
    
    const normalized = providerRegistry[provider](coopPayload);
    expect(normalized.provider).toBe("COOPERATIVE");
    expect(normalized.amount).toBe(15000);
  });

  test('6. PayPal International Payment', async () => {
    const paypalPayload = {
      event_type: "PAYMENT.CAPTURE.COMPLETED",
      resource: {
        id: "PAY-123456789",
        amount: { total: "100", currency: "USD" },
        invoice_number: "INV-A101-001",
        payer: { email_address: "john@test.com" }
      }
    };

    const provider = detectProviderWithConfidence(paypalPayload);
    expect(provider).toBe("PAYPAL");
    
    const normalized = providerRegistry[provider](paypalPayload);
    expect(normalized.provider).toBe("PAYPAL");
    expect(normalized.amount).toBeGreaterThan(14000); // Should convert USD to KES
    expect(normalized.originalCurrency).toBe("USD");
  });

  test('7. Provider Validation', async () => {
    const validMpesa = {
      TransID: "TEST123",
      TransAmount: "1000",
      BillRefNumber: "A101"
    };

    const invalidMpesa = {
      InvalidField: "test"
    };

    expect(validateProviderPayload("MPESA", validMpesa)).toBe(true);
    expect(validateProviderPayload("MPESA", invalidMpesa)).toBe(false);
  });

  test('8. Phone Number Normalization', async () => {
    const testCases = [
      { input: "0712345678", expected: "254712345678" },
      { input: "+254712345678", expected: "254712345678" },
      { input: "254712345678", expected: "254712345678" },
      { input: "712345678", expected: "254712345678" }
    ];

    testCases.forEach(({ input, expected }) => {
      const payload = {
        TransID: `TEST-${input}`,
        TransAmount: "1000",
        BillRefNumber: "A101",
        MSISDN: input
      };

      const normalized = providerRegistry.MPESA(payload);
      expect(normalized.phone).toBe(expected);
    });
  });

  test('9. House Number Extraction', async () => {
    const testCases = [
      { input: "RENT HSE A101", expected: "A101" },
      { input: "APT 5B", expected: "5B" },
      { input: "UNIT-C15", expected: "C15" },
      { input: "REF-2024-A101", expected: "2024-A101" }
    ];

    testCases.forEach(({ input, expected }) => {
      const payload = {
        TransID: `TEST-${Date.now()}`,
        TransAmount: "1000",
        BillRefNumber: input
      };

      const normalized = providerRegistry.MPESA(payload);
      expect(normalized.accountRef).toBe(expected);
    });
  });
});