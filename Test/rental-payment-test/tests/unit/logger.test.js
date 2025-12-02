import { log, error } from '../../src/utils/logger.js';

describe('Logger', () => {
  test('log function should be defined', () => {
    expect(typeof log).toBe('function');
  });

  test('error function should be defined', () => {
    expect(typeof error).toBe('function');
  });

  test('should log without throwing errors', () => {
    expect(() => log('Test message')).not.toThrow();
  });
});