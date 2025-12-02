import mongoose from 'mongoose';
import { processPayment } from './src/services/paymentService.js';
import Landlord from './src/config/landlord.js';
import Tenant from './src/config/tenant.js';
import Property from './src/config/property.js';
import Invoice from './src/config/invoice.js';
import PaymentTransaction from './src/config/paymentTransaction.js';
import SubscriptionPlan from './src/config/subscriptionPlan.js';
import { log, error } from './src/utils/logger.js';

async function runManualTests() {
  try {
    log('🚀 STARTING MANUAL PAYMENT SYSTEM TESTS');
    
    // Connect to test database
    await mongoose.connect('mongodb://localhost:27017/rental-payment-test');
    log('✅ Connected to MongoDB');

    // Clean existing data
    await Promise.all([
      Landlord.deleteMany({}),
      Tenant.deleteMany({}),
      Property.deleteMany({}),
      Invoice.deleteMany({}),
      PaymentTransaction.deleteMany({}),
      SubscriptionPlan.deleteMany({})
    ]);

    // Create test data
    const plan = await SubscriptionPlan.create({
      name: "Test Plan",
      price: 99,
      maxTenants: 100,
      maxProperties: 50
    });

    const landlord = await Landlord.create({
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

    const property = await Property.create({
      title: "Test Apartment",
      address: { street: "Test Street", city: "Nairobi" },
      rentAmount: 15000,
      landlord: landlord._id,
      bedrooms: 2,
      bathrooms: 1
    });

    const tenant = await Tenant.create({
      name: "John Doe",
      email: "john@test.com", 
      phone: "254712345678",
      houseNumber: "A101",
      monthlyRent: 15000,
      landlord: landlord._id,
      property: property._id,
      status: "active"
    });

    await Invoice.create({
      tenant: tenant._id,
      landlord: landlord._id,
      property: property._id,
      amount: 15000,
      invoiceNumber: `INV-${Date.now()}`,
      dueDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      status: "UNPAID"
    });

    log('✅ Test data created successfully');

    // TEST 1: Direct match payment
    log('\n🧪 TEST 1: Direct House Number Match');
    const payment1 = {
      provider: "MPESA",
      transId: `DIRECT${Date.now()}`,
      account: "123456",
      accountRef: "A101",
      phone: "254712345678",
      amount: 15000,
      raw: { test: "direct match" }
    };

    const result1 = await processPayment(payment1);
    log(`✅ Direct match result: ${result1.status}`);

    // TEST 2: Fuzzy match
    log('\n🧪 TEST 2: Fuzzy Match');
    const payment2 = {
      provider: "MPESA",
      transId: `FUZZY${Date.now()}`,
      account: "123456", 
      accountRef: "A1O1", // Similar to A101
      phone: "254712345678",
      amount: 15000,
      raw: { test: "fuzzy match" }
    };

    const result2 = await processPayment(payment2);
    log(`✅ Fuzzy match result: ${result2.status}`);

    // TEST 3: Phone match
    log('\n🧪 TEST 3: Phone Number Match');
    const payment3 = {
      provider: "MPESA",
      transId: `PHONE${Date.now()}`,
      account: "123456",
      accountRef: "UNKNOWN123",
      phone: "254712345678", // Known phone
      amount: 15000,
      raw: { test: "phone match" }
    };

    const result3 = await processPayment(payment3);
    log(`✅ Phone match result: ${result3.status}`);

    // TEST 4: Unapplied payment
    log('\n🧪 TEST 4: Unapplied Payment');
    const payment4 = {
      provider: "MPESA",
      transId: `UNAPPLIED${Date.now()}`,
      account: "123456",
      accountRef: "UNKNOWN999",
      phone: "254799999999", // Unknown
      amount: 15000,
      raw: { test: "unapplied" }
    };

    const result4 = await processPayment(payment4);
    log(`✅ Unapplied payment result: ${result4.status}`);

    // TEST 5: Duplicate payment
    log('\n🧪 TEST 5: Duplicate Payment Detection');
    const payment5 = {
      provider: "MPESA",
      transId: "DUPLICATE123",
      account: "123456",
      accountRef: "A101",
      phone: "254712345678",
      amount: 15000,
      raw: { test: "duplicate" }
    };

    const result5a = await processPayment(payment5);
    const result5b = await processPayment(payment5);
    log(`✅ First processing: ${result5a.status}`);
    log(`✅ Second processing: ${result5b.status}`);

    // Generate test report
    log('\n📊 TEST REPORT');
    const payments = await PaymentTransaction.find({});
    const invoices = await Invoice.find({});
    
    log(`Total payments processed: ${payments.length}`);
    log(`Invoice statuses: ${invoices.map(i => i.status).join(', ')}`);

    payments.forEach(p => {
      log(`Payment: ${p.providerTransactionId} - ${p.status} - ${p.resolutionMethod}`);
    });

    log('\n🎉 ALL TESTS COMPLETED SUCCESSFULLY!');

  } catch (err) {
    error('❌ TEST FAILED:', err);
  } finally {
    await mongoose.disconnect();
    log('🔌 MongoDB disconnected');
  }
}

runManualTests();