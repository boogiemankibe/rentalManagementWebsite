import { log, warn } from "../utils/logger.js";
import { normalizePhoneNumber, extractHouseNumber } from "../utils/helpers.js";

/**
 * Dedicated M-PESA provider with enhanced error handling and format support
 */
export function extractMpesa(payload) {
  try {
    const body = payload.Body || payload;
    
    let transId, amount, reference, phone, account;

    // Handle different M-Pesa webhook formats
    
    // Format 1: Standard C2B confirmation
    if (body.TransID) {
      transId = body.TransID;
      amount = Number(body.TransAmount) || 0;
      reference = body.BillRefNumber;
      phone = body.MSISDN;
      account = body.ShortCode;
    }
    // Format 2: STK Callback
    else if (body.stkCallback) {
      const callback = body.stkCallback;
      transId = callback.CheckoutRequestID;
      const items = callback.CallbackMetadata?.Item || [];
      amount = Number(items.find(i => i.Name === "Amount")?.Value) || 0;
      reference = items.find(i => i.Name === "BillRefNumber")?.Value;
      phone = items.find(i => i.Name === "PhoneNumber")?.Value;
      account = body.MerchantRequestID ? body.MerchantRequestID.split('_')[0] : null;
    }
    // Format 3: Alternative STK format (case-sensitive)
    else if (body.StkCallback) {
      const callback = body.StkCallback;
      transId = callback.CheckoutRequestID;
      const items = callback.CallbackMetadata?.Item || [];
      amount = Number(items.find(i => i.Name === "Amount")?.Value) || 0;
      reference = items.find(i => i.Name === "BillRefNumber")?.Value;
      phone = items.find(i => i.Name === "PhoneNumber")?.Value;
    }
    // Format 4: Raw transaction data
    else {
      transId = payload.TransID || payload.transactionId;
      amount = Number(payload.TransAmount || payload.amount || 0);
      reference = payload.BillRefNumber || payload.reference;
      phone = payload.MSISDN || payload.phoneNumber;
      account = payload.ShortCode || payload.businessShortCode;
    }

    // Enhanced M-PESA specific reference parsing
    let accountRef = reference;
    let extractedInvoice = null;

    if (reference) {
      // M-PESA specific invoice pattern
      const invoicePattern = /(INV-\d+-[A-Z0-9\-]+)/i;
      const invoiceMatch = reference.match(invoicePattern);
      if (invoiceMatch) {
        extractedInvoice = invoiceMatch[1];
        const houseMatch = extractedInvoice.match(/INV-\d+-([A-Z0-9\-]+)$/i);
        if (houseMatch) accountRef = houseMatch[1];
      }
      
      // Use shared house number extraction if no invoice
      if (!accountRef || accountRef === reference) {
        accountRef = extractHouseNumber(reference) || reference;
      }
    }

    const normalized = {
      provider: "MPESA",
      transId: transId || `MPESA-${Date.now()}-${Math.random().toString(36).substring(7)}`,
      amount,
      reference,
      accountRef: accountRef || reference,
      account,
      phone: normalizePhoneNumber(phone),
      extractedInvoice,
      raw: payload
    };

    log("M-Pesa payment processed", {
      transactionId: normalized.transId,
      amount: normalized.amount,
      originalReference: reference,
      extractedAccountRef: normalized.accountRef,
      extractedInvoice: normalized.extractedInvoice,
      phone: normalized.phone,
      hasInvoice: !!normalized.extractedInvoice
    });

    return normalized;

  } catch (error) {
    warn("M-PESA extraction failed", {
      error: error.message,
      payloadKeys: Object.keys(payload || {})
    });
    return null;
  }
}

/**
 * Validate M-Pesa payload structure
 */
export function validateMpesaPayload(payload) {
  try {
    const hasRequired = !!(payload.TransID || payload.stkCallback || payload.StkCallback || payload.Body?.TransID);
    const amount = Number(payload.TransAmount || payload.Body?.TransAmount || 0);
    
    if (!hasRequired) {
      warn("M-Pesa payload missing required fields", {
        payloadKeys: Object.keys(payload || {}),
        bodyKeys: payload.Body ? Object.keys(payload.Body) : 'No Body'
      });
      return false;
    }
    
    if (amount <= 0) {
      warn("M-Pesa payload has invalid amount", { amount });
      return false;
    }
    
    return true;
  } catch (error) {
    warn("Error validating M-Pesa payload", { error: error.message });
    return false;
  }
}