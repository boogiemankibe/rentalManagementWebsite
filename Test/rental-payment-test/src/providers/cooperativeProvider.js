import { log, warn } from "../utils/logger.js";
import { normalizePhoneNumber, extractHouseNumber, safeNumber } from "../utils/helpers.js";

/**
 * Cooperative Bank provider handler
 */
export function extractCooperative(payload) {
  try {
    const body = payload.Body || payload;
    
    let transId, amount, reference, phone, account;

    // Cooperative Bank specific formats
    if (body.TransactionID) {
      transId = body.TransactionID;
      amount = safeNumber(body.TransactionAmount || body.Amount);
      reference = body.Reference || body.Description;
      phone = body.PhoneNumber || body.MSISDN;
      account = body.AccountNumber || body.MerchantCode;
    }
    // Co-op Mobile format
    else if (body.CoopMobileTransaction) {
      transId = body.CoopMobileTransaction.TransactionID;
      amount = safeNumber(body.CoopMobileTransaction.Amount);
      reference = body.CoopMobileTransaction.Reference;
      phone = body.CoopMobileTransaction.PhoneNumber;
      account = body.CoopMobileTransaction.MerchantCode;
    }
    // Fallback format
    else {
      transId = payload.TransactionID || payload.transactionId;
      amount = safeNumber(payload.TransactionAmount || payload.amount);
      reference = payload.Reference || payload.reference;
      phone = payload.PhoneNumber || payload.phone;
      account = payload.AccountNumber || payload.account;
    }

    const accountRef = extractHouseNumber(reference) || reference;

    const normalized = {
      provider: "COOPERATIVE",
      transId: transId || `COOP-${Date.now()}-${Math.random().toString(36).substring(7)}`,
      amount,
      reference,
      accountRef: accountRef || reference,
      account,
      phone: normalizePhoneNumber(phone),
      raw: payload
    };

    log("Cooperative Bank payment processed", {
      transactionId: normalized.transId,
      amount: normalized.amount,
      reference: normalized.reference,
      accountRef: normalized.accountRef
    });

    return normalized;

  } catch (error) {
    warn("Cooperative Bank extraction failed", {
      error: error.message,
      payloadKeys: Object.keys(payload || {})
    });
    return null;
  }
}

/**
 * Validate Cooperative Bank payload
 */
export function validateCooperativePayload(payload) {
  try {
    const hasRequired = !!(payload.TransactionID || payload.CoopMobileTransaction);
    const amount = safeNumber(payload.TransactionAmount || payload.Amount || 0);
    
    if (!hasRequired) {
      warn("Cooperative payload missing required fields", {
        payloadKeys: Object.keys(payload || {})
      });
      return false;
    }
    
    if (amount <= 0) {
      warn("Cooperative payload has invalid amount", { amount });
      return false;
    }
    
    return true;
  } catch (error) {
    warn("Error validating Cooperative payload", { error: error.message });
    return false;
  }
}