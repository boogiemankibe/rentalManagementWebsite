import PaymentResolutionEngine from '../../src/services/paymentResolutionEngine';

// Mock the Tenant model with a simple implementation
const mockTenantFindOne = jest.fn();
const mockTenantFind = jest.fn();

jest.mock('../../src/config/tenant', () => ({
  findOne: (...args) => mockTenantFindOne(...args),
  find: (...args) => mockTenantFind(...args)
}));

// Mock the Payment model
jest.mock('../../src/config/paymentTransaction', () => ({
  findOne: jest.fn().mockReturnValue({
    sort: jest.fn().mockReturnValue({
      lean: jest.fn().mockResolvedValue(null) // No recent payment
    })
  })
}));

describe('Payment Resolution Engine', () => {
  let engine;
  const mockLandlordId = 'landlord123';

  beforeEach(() => {
    engine = new PaymentResolutionEngine();
    jest.clearAllMocks();
    
    // Reset the mocks
    mockTenantFindOne.mockReset();
    mockTenantFind.mockReset();
  });

  describe('Direct house number matching', () => {
    it('should return 1.0 confidence on exact match', async () => {
      const mockTenant = { 
        _id: 'tenant123', 
        houseNumber: 'A101',
        landlord: 'landlord123'
      };
      
      mockTenantFindOne.mockResolvedValue(mockTenant);

      const result = await engine.directHouseNumberMatch('A101', mockLandlordId);

      expect(result.confidence).toBe(1.0);
      expect(result.tenant).toEqual(mockTenant);
      
      // Verify the query
      expect(mockTenantFindOne).toHaveBeenCalledWith({
        landlord: mockLandlordId,
        status: 'active',
        houseNumber: 'A101'
      });
    });

    it('should return 0 confidence when no tenant found', async () => {
      mockTenantFindOne.mockResolvedValue(null);

      const result = await engine.directHouseNumberMatch('INVALID', mockLandlordId);

      expect(result.confidence).toBe(0);
      expect(result.tenant).toBeUndefined();
    });
  });

  describe('Enhanced phone number matching', () => {
    it('should return high confidence for a single match', async () => {
      const mockTenants = [{ 
        _id: 'tenant123', 
        phone: '254712345678',
        houseNumber: 'A101'
      }];
      
      // Mock the find method to return our mock tenants
      mockTenantFind.mockReturnValue({
        lean: jest.fn().mockResolvedValue(mockTenants)
      });

      const result = await engine.enhancedPhoneNumberMatch('254712345678', mockLandlordId);

      // For now, just test the result without checking query arguments
      expect(result.confidence).toBe(0.95);
      expect(result.tenant).toEqual(mockTenants[0]);
    });

    it('should return lower confidence for multiple matches', async () => {
      const mockTenants = [
        { _id: 'tenant1', phone: '254712345678', houseNumber: 'A101' },
        { _id: 'tenant2', phone: '254712345678', houseNumber: 'A102' }
      ];
      
      mockTenantFind.mockReturnValue({
        lean: jest.fn().mockResolvedValue(mockTenants)
      });

      const result = await engine.enhancedPhoneNumberMatch('254712345678', mockLandlordId);

      expect(result.confidence).toBe(0.7);
      expect(result.tenant).toEqual(mockTenants[0]);
    });

    it('should return 0 confidence when no tenants match the phone', async () => {
      mockTenantFind.mockReturnValue({
        lean: jest.fn().mockResolvedValue([])
      });

      const result = await engine.enhancedPhoneNumberMatch('254700000000', mockLandlordId);

      expect(result.confidence).toBe(0);
    });
  });
});