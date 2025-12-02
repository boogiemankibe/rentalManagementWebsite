// test-mpesa.js
import dotenv from "dotenv";
dotenv.config();

import { getAccessToken, simulateC2B, initiateSTKPush, checkSTKPushStatus, clearTokenCache } from "./mpesaclient.js";

async function run() {
  try {
    clearTokenCache();
    const token = await getAccessToken();
    console.log("access token obtained:", !!token);

    // simulate C2B (sandbox number example - replace with your sandbox msisdn)
    const sim = await simulateC2B({ amount: 10, msisdn: "254708374149", billRefNumber: "TestRef" });
    console.log("simulateC2B response:", sim);

    // Initiate STK Push - replace phoneNumber with a sandbox test msisdn
    const stk = await initiateSTKPush({
      phoneNumber: "0708374149",
      amount: 1,
      accountReference: "TestAcc",
      transactionDesc: "Integration test",
    });
    console.log("initiateSTKPush response:", stk);

    if (stk && stk.CheckoutRequestID) {
      // Wait a bit (or prompt user to approve the push in sandbox) then check
      console.log("Waiting 10s before status check (you may need to approve via the sandbox)...");

      await new Promise((r) => setTimeout(r, 10000));

      const status = await checkSTKPushStatus(stk.CheckoutRequestID);
      console.log("STK status:", status);
    }
  } catch (err) {
    console.error("Integration test error:", err.response?.data || err.message);
  }
}

run();
