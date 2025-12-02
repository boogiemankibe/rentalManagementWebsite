import { clearBalanceCache, getCacheSize } from '../../src/utils/tenantBalance.js';

describe('Tenant Balance Utility', () => {
  beforeEach(() => {
    clearBalanceCache();
  });

  test('clearBalanceCache should work', () => {
    expect(() => clearBalanceCache()).not.toThrow();
  });

  test('getCacheSize should return a number', () => {
    expect(typeof getCacheSize()).toBe('number');
  });
});