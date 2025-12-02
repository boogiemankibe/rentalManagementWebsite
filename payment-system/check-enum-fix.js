// check-enum-fix.js
import PaymentTransaction from './src/config/paymentTransaction.js';

console.log('🔍 Validating PaymentTransaction enum values...');

const schemaPath = PaymentTransaction.schema.path('resolutionMethod');
const validEnums = schemaPath.enumValues;

console.log('✅ Valid resolutionMethod values:', validEnums);
console.log('❌ Tests are using: "direct"');
console.log('💡 Should use: "direct_match" or other valid values');

// Test if "direct_match" is valid
const isValid = validEnums.includes('direct_match');
console.log(`✓ "direct_match" is ${isValid ? 'VALID' : 'INVALID'}`);

// Show all valid alternatives
console.log('\n🎯 Valid alternatives to use in tests:');
validEnums.forEach(method => {
  console.log(`   - "${method}"`);
});