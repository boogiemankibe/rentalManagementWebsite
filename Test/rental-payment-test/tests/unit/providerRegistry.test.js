// Mock all providers properly using standard jest.mock

jest.mock('../../src/providers/mpesaProvider.js', () => ({
  extractMpesa: jest.fn(),
  validateMpesaPayload: jest.fn().mockReturnValue(true)
}));

jest.mock('../../src/providers/equityProvider.js', () => ({
  extractEquity: jest.fn(),
  validateEquityPayload: jest.fn().mockReturnValue(true)
}));

jest.mock('../../src/providers/kcbProvider.js', () => ({
  extractKcb: jest.fn(),
  validateKcbPayload: jest.fn().mockReturnValue(true)
}));

jest.mock('../../src/providers/cooperativeProvider.js', () => ({
  extractCooperative: jest.fn(),
  validateCooperativePayload: jest.fn().mockReturnValue(true)
}));

jest.mock('../../src/providers/paypalProvider.js', () => ({
  extractPaypal: jest.fn(),
  validatePaypalPayload: jest.fn().mockReturnValue(true)
}));

jest.mock('../../src/utils/logger.js', () => ({
  log: jest.fn(),
  warn: jest.fn(),
}));

// Import the module under test *after* mocking its dependencies
import { 
  detectProviderWithConfidence, 
  isProviderSupported, 
  validateProviderPayload 
} from '../../src/utils/providerRegistry.js';

describe('Provider Registry - Detection and Validation', () => {

  // Clear mock usage before each test
  beforeEach(() => {
    jest.clearAllMocks();
  });

  // --- Detection Tests ---

  test('should detect MPESA provider with high confidence using TransID', () => {
    const mpesaPayload = {
      TransID: "MPE123456789", // +10 score
      TransAmount: "15000",
      BillRefNumber: "A101" // +8 score
    };

    const provider = detectProviderWithConfidence(mpesaPayload);
    expect(provider).toBe("MPESA");
  });

  test('should detect EQUITY Bank provider with high confidence', () => {
    const equityPayload = {
      TransactionID: "EQ123456789", // +8 score
      BankCode: "EQUITY", // +12 score
      TransactionAmount: "15000"
    };

    const provider = detectProviderWithConfidence(equityPayload);
    expect(provider).toBe("EQUITY");
  });
  
  test('should return UNKNOWN if confidence score is too low', () => {
    const lowConfidencePayload = {
      TransactionID: "SOME_RANDOM_ID",
      Amount: 100
    };

    const provider = detectProviderWithConfidence(lowConfidencePayload);
    expect(provider).toBe("UNKNOWN");
  });
  
  // --- Support and Validation Tests ---

  test('should correctly check if a provider is supported', () => {
    expect(isProviderSupported("MPESA")).toBe(true);
    expect(isProviderSupported("EQUITY")).toBe(true);
    expect(isProviderSupported("PAYPAL")).toBe(true); 
    expect(isProviderSupported("UNKNOWN_BANK")).toBe(false);
  });
  
  it('should use external validator for payload validation', () => {
    const payload = {
      BusinessShortCode: '123456',
      TransactionType: 'CustomerPayBillOnline',
      Amount: '1000',
      PartyA: '254712345678',
      PartyB: '123456',
      PhoneNumber: '254712345678',
      CallBackURL: 'https://example.com/callback',
      AccountReference: 'A101',
      TransactionDesc: 'Rent Payment'
    };
    
    // These should now return true due to our mocks
    expect(validateProviderPayload("MPESA", payload)).toBe(true); 
    expect(validateProviderPayload("PAYPAL", payload)).toBe(true);
    expect(validateProviderPayload("UNKNOWN", payload)).toBe(false);
  });
});
