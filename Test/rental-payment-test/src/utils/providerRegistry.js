import { extractMpesa, validateMpesaPayload } from "../providers/mpesaProvider.js";
import { extractEquity, validateEquityPayload } from "../providers/equityProvider.js";
import { extractKcb, validateKcbPayload } from "../providers/kcbProvider.js";
import { extractCooperative, validateCooperativePayload } from "../providers/cooperativeProvider.js";
import { extractPaypal, validatePaypalPayload } from "../providers/paypalProvider.js";
import { log, warn } from "./logger.js";

// DEDICATED PROVIDER REGISTRY
export const providerRegistry = {
  MPESA: extractMpesa,
  EQUITY: extractEquity,
  KCB: extractKcb,
  COOPERATIVE: extractCooperative,
  PAYPAL: extractPaypal,
  // NO "BANK" fallback - each bank has dedicated handler
};

// DEDICATED VALIDATOR REGISTRY
// Maps a provider name to its specific validation function imported from the provider file.
export const providerValidators = {
  MPESA: validateMpesaPayload,
  EQUITY: validateEquityPayload,
  KCB: validateKcbPayload,
  COOPERATIVE: validateCooperativePayload,
  PAYPAL: validatePaypalPayload,
};

/**
 * Smart provider detection with bank-specific patterns
 */
export function detectProviderWithConfidence(payload) {
  const providers = [
    { name: "MPESA", score: 0 },
    { name: "EQUITY", score: 0 },
    { name: "KCB", score: 0 },
    { name: "COOPERATIVE", score: 0 },
    { name: "PAYPAL", score: 0 },
  ];

  // MPESA detection (highest confidence)
  if (payload.TransID) providers[0].score += 10;
  if (payload.BillRefNumber) providers[0].score += 8;
  if (payload.stkCallback) providers[0].score += 12;
  if (payload.ShortCode) providers[0].score += 6;

  // Equity Bank detection
  if (payload.BankCode === "EQUITY") providers[1].score += 12;
  if (payload.bank === "EQUITY") providers[1].score += 10;
  if (payload.TransactionID?.startsWith("EQ")) providers[1].score += 8;
  if (payload.EazzyAppTransaction) providers[1].score += 9;

  // KCB Bank detection
  if (payload.BankCode === "KCB") providers[2].score += 12;
  if (payload.bank === "KCB") providers[2].score += 10;
  if (payload.TransactionID?.startsWith("KCB")) providers[2].score += 8;
  if (payload.KCBMobileTransaction) providers[2].score += 9;

  // Cooperative Bank detection
  if (payload.BankCode === "COOPERATIVE") providers[3].score += 12;
  if (payload.bank === "COOPERATIVE") providers[3].score += 10;
  if (payload.TransactionID?.startsWith("COOP")) providers[3].score += 8;
  if (payload.CoopMobileTransaction) providers[3].score += 9;

  // PayPal detection
  if (payload.event_type?.startsWith("PAYMENT.")) providers[4].score += 12;
  if (payload.resource?.id?.startsWith("PAY-")) providers[4].score += 10;

  // Sort by confidence score
  providers.sort((a, b) => b.score - a.score);
  
  const bestMatch = providers[0];
  
  if (bestMatch.score >= 5) { // Minimum confidence threshold
    log("Provider detected", {
      provider: bestMatch.name,
      confidence: bestMatch.score,
      detectedBy: getDetectionMethod(providers)
    });
    
    return bestMatch.name;
  }
  
  warn("Unknown provider payload", { 
    payloadKeys: Object.keys(payload),
    topCandidate: bestMatch.name,
    confidence: bestMatch.score
  });
  
  return "UNKNOWN";
}

/**
 * Helper to show detection method for debugging
 */
function getDetectionMethod(providers) {
  const methods = [];
  const best = providers[0];
  
  if (best.name === "MPESA" && best.score >= 10) methods.push("MPESA TransID/STK");
  if (best.name === "EQUITY" && best.score >= 8) methods.push("Equity BankCode/TransactionID");
  if (best.name === "KCB" && best.score >= 8) methods.push("KCB BankCode/TransactionID");
  if (best.name === "COOPERATIVE" && best.score >= 8) methods.push("Cooperative BankCode/TransactionID");
  if (best.name === "PAYPAL" && best.score >= 10) methods.push("PayPal event_type");
  
  return methods.join(", ") || "Low confidence";
}

/**
 * Validate payload for specific provider
 * Now uses the external validator function from providerValidators registry.
 */
export function validateProviderPayload(provider, payload) {
  const validator = providerValidators[provider];
  
  if (!validator) {
    warn("No validator for provider", { provider });
    return false;
  }

  return validator(payload);
}

/**
 * Check if provider is supported
 */
export function isProviderSupported(provider) {
  return !!providerRegistry[provider];
}

/**
 * Get list of supported providers
 */
export function getSupportedProviders() {
  return Object.keys(providerRegistry);
}

/**
 * Get provider display name
 */
export function getProviderDisplayName(provider) {
  const names = {
    MPESA: "M-Pesa",
    EQUITY: "Equity Bank",
    KCB: "KCB Bank", 
    COOPERATIVE: "Cooperative Bank",
    PAYPAL: "PayPal"
  };
  
  return names[provider] || provider;
}
