import { log, warn } from "../utils/logger.js";
import { normalizePhoneNumber, extractHouseNumber, safeNumber } from "../utils/helpers.js";

/**
 * KCB Bank provider handler
 */
export function extractKcb(payload) {
  try {
    const body = payload.Body || payload;
    
    let transId, amount, reference, phone, account;

    // KCB Bank specific formats
    if (body.TransactionID) {
      transId = body.TransactionID;
      amount = safeNumber(body.TransactionAmount || body.Amount);
      reference = body.Reference || body.Description;
      phone = body.PhoneNumber || body.MSISDN;
      account = body.AccountNumber || body.MerchantCode;
    }
    // KCB Mobi format
    else if (body.KCBMobileTransaction) {
      transId = body.KCBMobileTransaction.TransactionID;
      amount = safeNumber(body.KCBMobileTransaction.Amount);
      reference = body.KCBMobileTransaction.Reference;
      phone = body.KCBMobileTransaction.PhoneNumber;
      account = body.KCBMobileTransaction.MerchantCode;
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
      provider: "KCB",
      transId: transId || `KCB-${Date.now()}-${Math.random().toString(36).substring(7)}`,
      amount,
      reference,
      accountRef: accountRef || reference,
      account,
      phone: normalizePhoneNumber(phone),
      raw: payload
    };

    log("KCB Bank payment processed", {
      transactionId: normalized.transId,
      amount: normalized.amount,
      reference: normalized.reference,
      accountRef: normalized.accountRef
    });

    return normalized;

  } catch (error) {
    warn("KCB Bank extraction failed", {
      error: error.message,
      payloadKeys: Object.keys(payload || {})
    });
    return null;
  }
}

/**
 * Validate KCB Bank payload
 */
export function validateKcbPayload(payload) {
  try {
    const hasRequired = !!(payload.TransactionID || payload.KCBMobileTransaction);
    const amount = safeNumber(payload.TransactionAmount || payload.Amount || 0);
    
    if (!hasRequired) {
      warn("KCB payload missing required fields", {
        payloadKeys: Object.keys(payload || {})
      });
      return false;
    }
    
    if (amount <= 0) {
      warn("KCB payload has invalid amount", { amount });
      return false;
    }
    
    return true;
  } catch (error) {
    warn("Error validating KCB payload", { error: error.message });
    return false;
  }
}