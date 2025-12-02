// src/utils/circuitBreaker.js
import { CircuitBreaker } from 'cockatiel';

export const paymentCircuitBreaker = new CircuitBreaker({
  threshold: 0.5,
  duration: 30000,
  halfOpenAfter: 60000
});