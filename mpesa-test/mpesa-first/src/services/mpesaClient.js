import axios from "axios";
import { Buffer } from "buffer";
import dotenv from "dotenv";
dotenv.config({ path: ".env" });

const MPESA_ENV = process.env.MPESA_ENV || "sandbox";
const shortCode = process.env.MPESA_SHORTCODE;
const passKey = process.env.MPESA_PASSKEY;
const consumerKey = process.env.CONSUMER_KEY;
const consumerSecret = process.env.CONSUMER_SECRET;

const endpoints = {
  sandbox: {
    oauth:
      "https://sandbox.safaricom.co.ke/oauth/v1/generate?grant_type=client_credentials",
    stk: "https://sandbox.safaricom.co.ke/mpesa/stkpush/v1/processrequest",
    registerUrl: "https://sandbox.safaricom.co.ke/mpesa/c2b/v1/registerurl",
    simulate: "https://sandbox.safaricom.co.ke/mpesa/c2b/v1/simulate",
  },
  production: {
    oauth:
      "https://api.safaricom.co.ke/oauth/v1/generate?grant_type=client_credentials",
    stk: "https://api.safaricom.co.ke/mpesa/stkpush/v1/processrequest",
    registerUrl: "https://api.safaricom.co.ke/mpesa/c2b/v1/registerurl",
    simulate: "https://api.safaricom.co.ke/mpesa/c2b/v1/simulate",
  },
};

const env = MPESA_ENV === "production" ? "production" : "sandbox";

let tokenCache = { access_token: null, expiry: 0 };

/** get OAuth token (caches in memory until expiry) */
export async function getAccessToken() {
  try {
    const now = Date.now();
    if (tokenCache.access_token && tokenCache.expiry > now + 5000)
      return tokenCache.access_token;

    const url = endpoints[env].oauth;
    const auth = Buffer.from(`${consumerKey}:${consumerSecret}`).toString(
      "base64"
    );

    console.log("Getting token with:", {
      url,
      env,
      consumerKey,
      consumerSecret,
    });

    const res = await axios.get(url, {
      headers: { Authorization: `Basic ${auth}` },
    });

    const { access_token, expires_in } = res.data;
    tokenCache = {
      access_token,
      expiry: now + expires_in * 1000,
    };
    return access_token;
  } catch (err) {
    console.error("Error getting token:", err.response?.data || err.message);
    throw err;
  }
}

function getTimestamp() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}${pad(
    d.getHours()
  )}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

/** STK push (Lipa Na M-Pesa Online) */
export async function stkPush({
  amount,
  phoneNumber,
  accountReference = "Ref",
  transactionDesc = "Payment",
  callbackUrl,
}) {
  const token = await getAccessToken();
  const timestamp = getTimestamp();
  const password = Buffer.from(`${shortCode}${passKey}${timestamp}`).toString(
    "base64"
  );

  const body = {
    BusinessShortCode: shortCode,
    Password: password,
    Timestamp: timestamp,
    TransactionType: "CustomerPayBillOnline",
    Amount: amount,
    PartyA: phoneNumber, // customer (format 2547xxxxxxxx)
    PartyB: shortCode,
    PhoneNumber: phoneNumber,
    CallBackURL: callbackUrl,
    AccountReference: accountReference,
    TransactionDesc: transactionDesc,
  };

  const res = await axios.post(endpoints[env].stk, body, {
    headers: { Authorization: `Bearer ${token}` },
  });

  return res.data;
}

/** Register C2B URLs */
export async function registerC2B({
  confirmationUrl,
  validationUrl,
  responseType = "Completed",
}) {
  const token = await getAccessToken();
  const body = {
    ShortCode: shortCode,
    ResponseType: responseType,
    ConfirmationURL: confirmationUrl,
    ValidationURL: validationUrl,
  };
  console.log("Registering C2B with body:", body);

  const res = await axios.post(endpoints[env].registerUrl, body, {
    headers: { Authorization: `Bearer ${token}` },
  });
  return res.data;
}

/** Simulate a C2B payment (sandbox) */
export async function simulateC2B({
  amount = 1,
  msisdn,
  billRefNumber = "Test123",
  commandID = "CustomerPayBillOnline",
}) {
  const token = await getAccessToken();
  const body = {
    ShortCode: shortCode,
    CommandID: commandID,
    Amount: amount,
    Msisdn: msisdn,
    BillRefNumber: billRefNumber,
  };
  const res = await axios.post(endpoints[env].simulate, body, {
    headers: { Authorization: `Bearer ${token}` },
  });
  return res.data;
}
