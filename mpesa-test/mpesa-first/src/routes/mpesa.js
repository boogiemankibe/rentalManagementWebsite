import express from "express";
import {
  getAccessToken,
  stkPush,
  registerC2B,
  simulateC2B,
} from "../services/mpesaClient.js";
const router = express.Router();

// get token (for debugging)
router.get("/token", async (req, res) => {
  try {
    const token = await getAccessToken();
    res.json({ access_token: token });
  } catch (err) {
    console.error(err?.response?.data || err.message);
    res.status(500).json({ error: "failed to get token" });
  }
});

/** STK Push - POST /mpesa/stkpush
 * body: { phoneNumber: '2547...', amount: 10, accountReference?:, transactionDesc?: }
 */
router.post("/stkpush", async (req, res) => {
  try {
    const { phoneNumber, amount, accountReference, transactionDesc } = req.body;
    const callbackUrl = `${process.env.PUBLIC_CALLBACK_BASE}/mpesa/callbacks/stk`; // optional
    const result = await stkPush({
      amount,
      phoneNumber,
      accountReference,
      transactionDesc,
      callbackUrl,
    });
    res.json(result);
  } catch (err) {
    console.error(err?.response?.data || err.message);
    res.status(500).json({ error: "stk push failed" });
  }
});

// Register C2B callback URLs
router.post("/c2b/register", async (req, res) => {
  try {
    const confirmationUrl = `${process.env.PUBLIC_CALLBACK_BASE}/callbacks/confirmation`;
    const validationUrl = `${process.env.PUBLIC_CALLBACK_BASE}/callbacks/validation`;
    const result = await registerC2B({ confirmationUrl, validationUrl });
    res.json(result);
  } catch (err) {
    console.error(err?.response?.data || err.message);
    res.status(500).json({ error: "register c2b failed" });
  }
});

// Simulate C2B payment (sandbox)
router.post("/c2b/simulate", async (req, res) => {
  try {
    const { msisdn, amount = 1, billRefNumber } = req.body;
    const result = await simulateC2B({ amount, msisdn, billRefNumber });
    res.json(result);
  } catch (err) {
    console.error(err?.response?.data || err.message);
    res.status(500).json({ error: "simulate c2b failed" });
  }
});

export default router;
