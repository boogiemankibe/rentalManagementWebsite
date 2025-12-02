import { getSupportedProviders, detectProviderWithConfidence } from './src/utils/providerRegistry.js';

console.log('🔧 PAYMENT SYSTEM SETUP VERIFICATION\n');

// Check supported providers
const providers = getSupportedProviders();
console.log('✅ Supported Providers:', providers);

// Test provider detection
const testPayloads = [
  { TransID: 'TEST123', TransAmount: '1000', BillRefNumber: 'A101' },
  { TransactionID: 'EQ123', TransactionAmount: '1000', BankCode: 'EQUITY' },
  { TransactionID: 'KCB123', TransactionAmount: '1000', BankCode: 'KCB' },
  { event_type: 'PAYMENT.CAPTURE.COMPLETED', resource: { id: 'PAY-123' } }
];

console.log('\n🧪 Provider Detection Tests:');
testPayloads.forEach((payload, index) => {
  const provider = detectProviderWithConfidence(payload);
  console.log(`  Test ${index + 1}: ${provider} - ${Object.keys(payload)}`);
});

console.log('\n🎉 SETUP VERIFICATION COMPLETE!');
console.log('\nNext steps:');
console.log('1. Run: npm test');
console.log('2. Run: npm run dev');
console.log('3. Test webhooks at: http://localhost:3000/webhook/payment');