// tests/resolutionEngine.test.js - SMART & CLEAN
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { PaymentResolutionEngine } from '../src/services/paymentResolutionEngine.js';
import Tenant from '../src/config/tenant.js';
import Landlord from '../src/config/landlord.js';
import Property from '../src/config/property.js';
import { jest } from '@jest/globals';

let mongoServer;

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
  jest.useFakeTimers();
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongoServer.stop();
  jest.useRealTimers();
});

afterEach(async () => {
  jest.clearAllTimers();
  const collections = mongoose.connection.collections;
  for (const key in collections) await collections[key].deleteMany({});
});

describe('Resolution Engine', () => {
  let landlord, tenant1;

  beforeEach(async () => {
    landlord = await Landlord.create({
      name: 'Smart',
      email: 's@test.com',
      password: 'hash',
      phone: '254700000000',
      plan: new mongoose.Types.ObjectId()
    });
    const prop = await Property.create({ title: 'Smart', landlord: landlord._id });
    tenant1 = await Tenant.create({
      name: 'Spy',
      phone: '254711111111',
      houseNumber: 'X1',
      landlord: landlord._id,
      property: prop._id
    });
  });

  test('Direct', async () => {
    const e = new PaymentResolutionEngine();
    const r = await e.directHouseNumberMatch('X1', landlord._id);
    expect(r.confidence).toBe(1.0);
  });

  test('Fuzzy', async () => {
    const e = new PaymentResolutionEngine();
    const r = await e.fuzzyHouseNumberMatch('X-1', landlord._id);
    expect(r.confidence).toBeGreaterThan(0.7);
  });

  test('Phone', async () => {
    const e = new PaymentResolutionEngine();
    for (const p of ['0711111111', '254711111111']) {
      const r = await e.phoneNumberMatch(p, landlord._id);
      expect(r.confidence).toBeGreaterThan(0.8);
    }
  });

  test('Similarity math', async () => {
    const engine = new PaymentResolutionEngine();
    expect(engine.calculateSimilarity('A1', 'A1')).toBe(1.0);
    expect(engine.calculateSimilarity('A-1', 'A1')).toBeGreaterThan(0.7);
    expect(engine.calculateSimilarity('A1', 'B1')).toBeLessThanOrEqual(0.5);
  });
});