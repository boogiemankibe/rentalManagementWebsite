import dotenv from "dotenv";
dotenv.config();

import axios from "axios";
import { Buffer } from "buffer";
import moment from "moment-timezone";
import { log, error, warn } from "./logger.js";

// -------------------------
// 🌍 CONFIGURATION
// -------------------------
const BASE = process.env.DARAJA_BASE_URL || "https://sandbox.safaricom.co.ke";
const SHORTCODE = process.env.DARAJA_SHORTCODE;
const CONSUMER_KEY = process.env.DARAJA_CONSUMER_KEY;
const CONSUMER_SECRET = process.env.DARAJA_CONSUMER_SECRET;
const PASSKEY = process.env.DARAJA_PASSKEY;
const BASE_URL = process.env.BASE_URL;

if (!SHORTCODE || !PASSKEY)
  warn("M-Pesa configuration incomplete", { SHORTCODE, PASSKEY: !!PASSKEY });

// -------------------------
// 🔐 TOKEN MANAGEMENT
// -------------------------
let tokenCache = { token: null, expiry: 0 };
let tokenLock = null; // concurrency lock

/** Clear token cache (useful for tests) */
export function clearTokenCache() {
  tokenCache = { token: null, expiry: 0 };
  log("M-Pesa token cache cleared");
}

/** Get access token (with caching, concurrency safety, retry, and backoff) */
export async function getAccessToken(retries = 3) {
  const now = Date.now();

  // ✅ Return cached token if valid
  if (tokenCache.token && tokenCache.expiry > now + 5000) {
    return tokenCache.token;
  }

  // ✅ Lock to prevent concurrent token fetches
  if (tokenLock) {
    log("Waiting for token lock to resolve...");
    return tokenLock;
  }

  if (!CONSUMER_KEY || !CONSUMER_SECRET) {
    throw new Error("Missing DARAJA_CONSUMER_KEY/SECRET in environment.");
  }

  // Begin token fetch under lock
  tokenLock = (async () => {
    let lastError;
    for (let attempt = 1; attempt <= retries; attempt++) {
      try {
        const url = `${BASE}/oauth/v1/generate?grant_type=client_credentials`;
        const auth = Buffer.from(`${CONSUMER_KEY}:${CONSUMER_SECRET}`).toString("base64");

        const response = await axios.get(url, {
          headers: {
            Authorization: `Basic ${auth}`,
            "Content-Type": "application/json",
          },
          timeout: 15000,
        });

        const { access_token, expires_in } = response.data;
        if (!access_token) throw new Error("No access_token received from Daraja API");

        const expiryTime = now + Number(expires_in) * 1000;
        tokenCache = { token: access_token, expiry: expiryTime };

        log("M-Pesa access token obtained", {
          attempt,
          expiresIn: `${expires_in}s`,
          cached: true,
        });

        return access_token;
      } catch (err) {
        lastError = err;
        if (attempt < retries) {
          const delay = Math.min(1000 * Math.pow(2, attempt - 1), 10000);
          warn(`M-Pesa token attempt ${attempt} failed; retrying in ${delay}ms`, {
            error: err.message,
            status: err.response?.status,
            data: err.response?.data,
          });
          await new Promise((resolve) => setTimeout(resolve, delay));
        }
      }
    }

    error("All M-Pesa token attempts failed", { error: lastError?.message });
    throw lastError;
  })();

  try {
    const token = await tokenLock;
    return token;
  } finally {
    tokenLock = null; // release lock
  }
}

// -------------------------
// 💳 C2B OPERATIONS
// -------------------------
export async function registerC2B({ confirmationUrl, validationUrl, responseType = "Completed" }) {
  if (!confirmationUrl || !validationUrl) {
    throw new Error("confirmationUrl and validationUrl are required");
  }

  try {
    const token = await getAccessToken();
    const body = {
      ShortCode: SHORTCODE,
      ResponseType: responseType,
      ConfirmationURL: confirmationUrl,
      ValidationURL: validationUrl,
    };

    const res = await axios.post(`${BASE}/mpesa/c2b/v1/registerurl`, body, {
      headers: { Authorization: `Bearer ${token}` },
      timeout: 15000,
    });

    log("C2B URLs registered successfully", { response: res.data });
    return res.data;
  } catch (err) {
    error("C2B registration failed", {
      error: err.message,
      status: err.response?.status,
      data: err.response?.data,
    });
    throw err;
  }
}

export async function simulateC2B({ amount = 1, msisdn, billRefNumber = "Test" }) {
  if (!msisdn) throw new Error("msisdn required for simulateC2B");

  try {
    const token = await getAccessToken();
    const body = {
      ShortCode: SHORTCODE,
      CommandID: "CustomerPayBillOnline",
      Amount: amount,
      Msisdn: msisdn,
      BillRefNumber: billRefNumber,
    };

    const res = await axios.post(`${BASE}/mpesa/c2b/v1/simulate`, body, {
      headers: { Authorization: `Bearer ${token}` },
      timeout: 15000,
    });

    log("C2B simulation successful", { msisdn, amount, response: res.data });
    return res.data;
  } catch (err) {
    error("C2B simulation failed", { error: err.message });
    throw err;
  }
}

// -------------------------
// 📱 STK PUSH OPERATIONS
// -------------------------
export async function initiateSTKPush({
  phoneNumber,
  amount,
  accountReference,
  transactionDesc,
}) {
  if (!phoneNumber || !amount || !accountReference) {
    throw new Error("phoneNumber, amount, and accountReference are required for STK Push");
  }
  if (!PASSKEY) throw new Error("PASSKEY is required for STK Push");

  try {
    const token = await getAccessToken();
    const timestamp = moment().tz("Africa/Nairobi").format("YYYYMMDDHHmmss");
    const password = Buffer.from(`${SHORTCODE}${PASSKEY}${timestamp}`).toString("base64");
    const formattedPhone = formatPhoneNumber(phoneNumber);

    const body = {
      BusinessShortCode: SHORTCODE,
      Password: password,
      Timestamp: timestamp,
      TransactionType: "CustomerPayBillOnline",
      Amount: amount,
      PartyA: formattedPhone,
      PartyB: SHORTCODE,
      PhoneNumber: formattedPhone,
      CallBackURL: `${BASE_URL}/api/payments/payment/stk-callback`,
      AccountReference: accountReference,
      TransactionDesc: transactionDesc || "Payment",
    };

    const res = await axios.post(`${BASE}/mpesa/stkpush/v1/processrequest`, body, {
      headers: { Authorization: `Bearer ${token}` },
      timeout: 15000,
    });

    const data = res.data;
    if (data.ResponseCode === "0") {
      log("STK Push initiated", {
        phoneNumber: formattedPhone,
        amount,
        accountReference,
        checkoutRequestID: data.CheckoutRequestID,
      });
    } else {
      warn("STK Push failed", {
        responseCode: data.ResponseCode,
        responseDescription: data.ResponseDescription,
      });
    }

    return data;
  } catch (err) {
    error("STK Push initiation error", { error: err.message });
    throw err;
  }
}

export async function checkSTKPushStatus(checkoutRequestID) {
  if (!checkoutRequestID) throw new Error("checkoutRequestID required");

  try {
    const token = await getAccessToken();
    const timestamp = moment().tz("Africa/Nairobi").format("YYYYMMDDHHmmss");
    const password = Buffer.from(`${SHORTCODE}${PASSKEY}${timestamp}`).toString("base64");

    const body = {
      BusinessShortCode: SHORTCODE,
      Password: password,
      Timestamp: timestamp,
      CheckoutRequestID: checkoutRequestID,
    };

    const res = await axios.post(`${BASE}/mpesa/stkpushquery/v1/query`, body, {
      headers: { Authorization: `Bearer ${token}` },
      timeout: 15000,
    });

    log("STK Push status checked", {
      checkoutRequestID,
      resultCode: res.data.ResultCode,
      resultDesc: res.data.ResultDesc,
    });

    return res.data;
  } catch (err) {
    error("STK Push status check failed", {
      checkoutRequestID,
      error: err.message,
      status: err.response?.status,
    });
    throw err;
  }
}

// -------------------------
// 📞 HELPERS
// -------------------------
function formatPhoneNumber(phone) {
  let clean = phone.replace(/\D/g, "");
  if (clean.startsWith("0")) clean = "254" + clean.slice(1);
  else if (clean.startsWith("+254")) clean = clean.slice(1);
  else if (!clean.startsWith("254")) clean = "254" + clean;

  if (clean.length !== 12) throw new Error(`Invalid phone number: ${phone}`);
  return clean;
}
