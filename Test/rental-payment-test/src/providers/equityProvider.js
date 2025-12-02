import { log, warn } from "../utils/logger.js";
import { normalizePhoneNumber, extractHouseNumber, safeNumber } from "../utils/helpers.js";

/**
 * Equity Bank provider handler
 */
export function extractEquity(payload) {
  try {
    const body = payload.Body || payload;
    
    let transId, amount, reference, phone, account;

    // Equity Bank specific formats
    if (body.TransactionID) {
      transId = body.TransactionID;
      amount = safeNumber(body.TransactionAmount || body.Amount);
      reference = body.Reference || body.Description;
      phone = body.PhoneNumber || body.MSISDN;
      account = body.AccountNumber || body.ShortCode;
    }
    // EazzyApp format
    else if (body.EazzyAppTransaction) {
      transId = body.EazzyAppTransaction.TransactionID;
      amount = safeNumber(body.EazzyAppTransaction.Amount);
      reference = body.EazzyAppTransaction.Reference;
      phone = body.EazzyAppTransaction.PhoneNumber;
      account = body.EazzyAppTransaction.MerchantCode;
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
      provider: "EQUITY",
      transId: transId || `EQUITY-${Date.now()}-${Math.random().toString(36).substring(7)}`,
      amount,
      reference,
      accountRef: accountRef || reference,
      account,
      phone: normalizePhoneNumber(phone),
      raw: payload
    };

    log("Equity Bank payment processed", {
      transactionId: normalized.transId,
      amount: normalized.amount,
      reference: normalized.reference,
      accountRef: normalized.accountRef
    });

    return normalized;

  } catch (error) {
    warn("Equity Bank extraction failed", {
      error: error.message,
      payloadKeys: Object.keys(payload || {})
    });
    return null;
  }
}

/**
 * Validate Equity Bank payload
 */
export function validateEquityPayload(payload) {
  try {
    const hasRequired = !!(payload.TransactionID || payload.EazzyAppTransaction);
    const amount = safeNumber(payload.TransactionAmount || payload.Amount || 0);
    
    if (!hasRequired) {
      warn("Equity payload missing required fields", {
        payloadKeys: Object.keys(payload || {})
      });
      return false;
    }
    
    if (amount <= 0) {
      warn("Equity payload has invalid amount", { amount });
      return false;
    }
    
    return true;
  } catch (error) {
    warn("Error validating Equity payload", { error: error.message });
    return false;
  }
}