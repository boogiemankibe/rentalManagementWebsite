// src/utils/rateLimiter.js
import rateLimit from 'express-rate-limit';

export const paymentRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100,
  message: 'Too many payment attempts, please try again later.',
  standardHeaders: true,
  legacyHeaders: false
});