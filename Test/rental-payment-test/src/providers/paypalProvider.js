import { log, warn } from "../utils/logger.js";
import { safeNumber } from "../utils/helpers.js";

/**
 * PayPal provider handler
 */
export function extractPaypal(payload) {
  try {
    const resource = payload.resource || {};
    
    let transId, amount, reference, currency, email;

    // PayPal webhook format
    if (payload.event_type && payload.resource) {
      transId = resource.id || payload.id;
      amount = safeNumber(resource.amount?.total || resource.amount?.value);
      currency = resource.amount?.currency || 'USD';
      reference = resource.invoice_number || resource.custom_id;
      email = resource.payer?.email_address;
    }
    // Alternative PayPal format
    else {
      transId = payload.transactionId || payload.payment_id;
      amount = safeNumber(payload.amount || payload.value);
      currency = payload.currency || 'USD';
      reference = payload.reference || payload.invoice_id;
      email = payload.email || payload.payer_email;
    }

    // Convert to KES if needed (simplified conversion)
    let finalAmount = amount;
    if (currency !== 'KES') {
      // Simple conversion rates (in production, use real-time rates)
      const rates = { USD: 150, EUR: 160, GBP: 190 };
      finalAmount = amount * (rates[currency] || 150);
    }

    const normalized = {
      provider: "PAYPAL",
      transId: transId || `PAYPAL-${Date.now()}-${Math.random().toString(36).substring(7)}`,
      amount: finalAmount,
      reference,
      accountRef: reference, // PayPal uses reference as account ref
      account: email,
      phone: null, // PayPal doesn't typically provide phone
      currency: 'KES', // Always convert to KES
      originalCurrency: currency,
      originalAmount: amount,
      raw: payload
    };

    log("PayPal payment processed", {
      transactionId: normalized.transId,
      amount: normalized.amount,
      originalAmount: amount,
      currency: currency,
      reference: normalized.reference
    });

    return normalized;

  } catch (error) {
    warn("PayPal extraction failed", {
      error: error.message,
      payloadKeys: Object.keys(payload || {})
    });
    return null;
  }
}

/**
 * Validate PayPal payload
 */
export function validatePaypalPayload(payload) {
  try {
    const hasRequired = !!(payload.resource || payload.transactionId);
    const amount = safeNumber(
      payload.resource?.amount?.total || 
      payload.resource?.amount?.value || 
      payload.amount || 0
    );
    
    if (!hasRequired) {
      warn("PayPal payload missing required fields", {
        payloadKeys: Object.keys(payload || {})
      });
      return false;
    }
    
    if (amount <= 0) {
      warn("PayPal payload has invalid amount", { amount });
      return false;
    }
    
    return true;
  } catch (error) {
    warn("Error validating PayPal payload", { error: error.message });
    return false;
  }
}