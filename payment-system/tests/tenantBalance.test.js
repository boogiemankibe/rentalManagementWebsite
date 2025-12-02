// tests/tenantBalance.test.js - FIXED & FLYING
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import Tenant from '../src/config/tenant.js';
import Invoice from '../src/config/invoice.js';
import Landlord from '../src/config/landlord.js';
import Property from '../src/config/property.js';
import { getTenantBalance, getTenantsBalances, clearBalanceCache } from '../src/utils/tenantBalance.js';

// ADD JEST GLOBALS
import { jest } from '@jest/globals';

let mongoServer;

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
  jest.useFakeTimers(); // FIX HANGING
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
  await new Promise(r => setTimeout(r, 100));
});

describe('Balance Engine', () => {
  let landlord, tenant, property;

  beforeEach(async () => {
    landlord = await Landlord.create({
      name: 'Boss',
      email: 'boss@test.com',
      password: 'hash',
      phone: '254700000000',
      plan: new mongoose.Types.ObjectId()
    });
    property = await Property.create({
      title: 'Apt',
      landlord: landlord._id,
      rentAmount: 5000
    });
    tenant = await Tenant.create({
      name: 'Guy',
      phone: '254711111111',
      houseNumber: 'G1',
      landlord: landlord._id,
      property: property._id,
      balance: 0,
      credits: []
    });
  });

  test('Owes', async () => {
    await Invoice.create({ tenant: tenant._id, amount: 8000, status: 'UNPAID' });
    expect(await getTenantBalance(tenant._id)).toBe(8000);
  });

  test('Clean', async () => {
    await Invoice.create({ tenant: tenant._id, amount: 5000, paidAmount: 5000, status: 'PAID' });
    await Invoice.create({ tenant: tenant._id, amount: 3000, status: 'UNPAID' });
    expect(await getTenantBalance(tenant._id)).toBe(3000);
  });

  test('Credit', async () => {
    await Invoice.create({ tenant: tenant._id, amount: 5000, status: 'UNPAID' });
    tenant.credits = [{ amount: 2000 }];
    await tenant.save();
    expect(await getTenantBalance(tenant._id)).toBe(3000);
  });

  test('Batch', async () => {
    const t2 = await Tenant.create({ name: 'T2', landlord: landlord._id, property: property._id });
    await Invoice.create({ tenant: tenant._id, amount: 5000, status: 'UNPAID' });
    await Invoice.create({ tenant: t2._id, amount: 4000, status: 'UNPAID' });
    const res = await getTenantsBalances([tenant._id, t2._id]);
    expect(res[0].balance).toBe(5000);
    expect(res[1].balance).toBe(4000);
  });
});