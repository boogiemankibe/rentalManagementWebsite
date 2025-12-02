import express from 'express';
import mongoose from 'mongoose';
import cors from 'cors';
import { config } from 'dotenv';
import { log, error, requestLogger } from './utils/logger.js';
import { universalWebhook } from './controllers/paymentController.js';

config();

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(cors());
app.use(express.json());
app.use(requestLogger);

// Routes
app.get('/health', (req, res) => {
  res.json({ status: 'OK', timestamp: new Date().toISOString() });
});

// Payment webhook endpoint
app.post('/webhook/payment', universalWebhook);

// Test endpoint to simulate payments
app.post('/test/payment', async (req, res) => {
  try {
    const { provider, payload } = req.body;
    
    // Simulate provider detection and processing
    const { detectProviderWithConfidence, providerRegistry } = await import('./utils/providerRegistry.js');
    const { processPayment } = await import('./services/paymentService.js');
    
    const detectedProvider = detectProviderWithConfidence(payload);
    if (detectedProvider === "UNKNOWN") {
      return res.status(400).json({ error: "Unknown provider", payload });
    }
    
    const normalized = providerRegistry[detectedProvider](payload);
    const result = await processPayment(normalized);
    
    res.json({
      success: true,
      provider: detectedProvider,
      result
    });
  } catch (err) {
    error("Test payment error", { error: err.message });
    res.status(500).json({ error: err.message });
  }
});

// Connect to MongoDB
async function connectDB() {
  try {
    await mongoose.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/rental-payment-test');
    log('MongoDB connected successfully');
  } catch (err) {
    error('MongoDB connection failed:', err);
    process.exit(1);
  }
}

// Start server
app.listen(PORT, async () => {
  await connectDB();
  log(`Payment System Test Server running on port ${PORT}`);
  log(`Available endpoints:`);
  log(`- GET  /health - Health check`);
  log(`- POST /webhook/payment - Universal payment webhook`);
  log(`- POST /test/payment - Test payment simulation`);
});

export default app;