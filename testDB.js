// src/server.js
import dotenv from "dotenv";
dotenv.config();

import express from "express";
import mongoose from "mongoose";

import connectDB from "./config/db.js";
import paymentRoutes from "./routes/paymentRoutes.js";
import authRoutes from "./routes/authRoutes.js";
import landlordRoutes from "./routes/landlordRoutes.js";
import propertyRoutes from "./routes/propertyRoutes.js";
import tenantRoutes from "./routes/tenantRoutes.js";
import invoiceRoutes from "./routes/invoices.js";
import healthRoutes from "./routes/health.js";

import registerC2BWithDaraja from "./utils/mpesaRegister.js";
import { startScheduler } from "./jobs/scheduler.js";
import { validateEnv } from "./utils/validateEnv.js"; // ✅ direct import
import { log, error } from "./utils/logger.js";
import errorHandler from "./middleware/errorHandler.js";

const app = express();
const PORT = process.env.PORT || 3000;

// ✅ Step 1: Validate environment variables early
try {
  validateEnv();
  log("Environment variables validated successfully");
} catch (err) {
  console.error("❌ Invalid environment variables:", err.message);
  throw err; // let nodemon or a process manager restart if needed
}


// ✅ Step 2: Connect to MongoDB
connectDB();

// ✅ Step 3: Middleware
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use((req, res, next) => {
  log("Incoming", { method: req.method, url: req.url });
  next();
});

// ✅ Step 4: Routes
app.use("/api/payments", paymentRoutes);
app.use("/api/auth", authRoutes);
app.use("/api/landlords", landlordRoutes);
app.use("/api/properties", propertyRoutes);
app.use("/api/tenants", tenantRoutes);
app.use("/api/invoices", invoiceRoutes);
app.use("/api/health", healthRoutes);

app.get("/", (req, res) =>
  res.send("🏠 Rental Management API - Payments Ready!")
);

// ✅ Optional route to clear DB
app.delete("/api/reset", async (req, res) => {
  try {
    await mongoose.connection.dropDatabase();
    res.json({ message: "Database reset complete" });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// ✅ Step 5: Start Server
const server = app.listen(PORT, async () => {
  log(`🚀 Server running on http://localhost:${PORT}`, { port: PORT });

  // Register Daraja C2B
  if (
    process.env.NGROK_URL &&
    process.env.DARAJA_CONSUMER_KEY &&
    process.env.DARAJA_CONSUMER_SECRET &&
    process.env.DARAJA_SHORTCODE
  ) {
    try {
      await registerC2BWithDaraja();
      log("✅ M-Pesa C2B registered");
    } catch (err) {
      error("M-Pesa registration failed", { err: err.message });
    }
  } else {
    log("⚠️ Missing Daraja/NGROK env; skipping registration");
  }

  // Start scheduler
  try {
     startScheduler();
    log("⏰ Scheduler started");
  } catch (err) {
    error("Failed to start scheduler", { err: err.message });
  }
});

// ✅ Step 6: Global error handler
app.use(errorHandler);

export default server;

