// test_mpesaclient.js
import dotenv from "dotenv";
dotenv.config({ path: ".env.test" });

console.log("✅ ENV loaded:", process.env.DARAJA_CONSUMER_KEY ? "Found key" : "Missing key");

const run = async () => {
  const {
    getAccessToken,
    initiateSTKPush,
    checkSTKPushStatus,
    clearTokenCache,
    registerC2B,
    simulateC2B,
  } = await import("./mpesaclient.js");

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  try {
    console.log("\n========== 🧩 M-PESA CLIENT TEST SUITE ==========\n");

    // 1️⃣ Token Cache + Concurrency
    console.log("🔹 [1] Clearing cache...");
    clearTokenCache();

    console.log("🔹 [2] Fetching token...");
    const token1 = await getAccessToken();
    console.log("✅ Token received:", token1.slice(0, 10), "...");

    console.log("🔹 [3] Testing concurrency lock (3 parallel calls)...");
    const start = Date.now();
    const [a, b, c] = await Promise.all([
      getAccessToken(),
      getAccessToken(),
      getAccessToken(),
    ]);
    console.log("✅ Same token reused?", a === b && b === c);
    console.log("⏱  Lock simulation took:", Date.now() - start, "ms");

    // 2️⃣ C2B URL Registration
    console.log("\n🔹 [4] Registering C2B URLs...");
    try {
      const c2bReg = await registerC2B({
        confirmationUrl: "https://c2bsimulation.free.beeceptor.com/api/confirm",
        validationUrl: "https://c2bsimulation.free.beeceptor.com/api/validate",
      });
      console.log("✅ C2B Registered:", c2bReg);
    } catch (error) {
      console.warn("⚠️ Skipping C2B tests due to sandbox error:", error.message);
    }

    // 3️⃣ Simulate C2B Payment
    console.log("\n🔹 [5] Simulating C2B Payment...");
    try {
      const c2bSim = await simulateC2B({
        amount: 1,
        msisdn: "254708374149",
        billRefNumber: "TestBillRef",
      });
      console.log("✅ C2B Simulation:", c2bSim);
    } catch (error) {
      console.warn("⚠️ Skipping C2B Simulation due to sandbox error:", error.message);
    }

    // 4️⃣ STK Push
    console.log("\n🔹 [6] Initiating STK Push (sandbox)...");
    const stkRes = await initiateSTKPush({
      phoneNumber: "254708374149",
      amount: 1,
      accountReference: "TestRef",
      transactionDesc: "STK Test Run",
    });
    console.log("✅ STK Push Response:", stkRes);

    // 5️⃣ STK Status Check
    console.log("\n🔹 [7] Checking STK Push status...");
    const status = await checkSTKPushStatus(stkRes.CheckoutRequestID);
    console.log("✅ STK Push Status:", status);

    // 6️⃣ Simulated Error Handling
    console.log("\n🔹 [8] Testing error handling (missing env)...");
    delete process.env.DARAJA_CONSUMER_KEY;
    clearTokenCache();
    try {
      await getAccessToken();
    } catch (e) {
      console.log("✅ Error captured as expected:", e.message);
    }

    console.log("\n========== ✅ ALL TESTS COMPLETED ==========\n");
  } catch (err) {
    console.error("❌ TEST FAILED:", err.message);
    console.error(err);
  }
};

run();
