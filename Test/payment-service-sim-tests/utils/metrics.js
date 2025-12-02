// src/utils/metrics.js
class PaymentMetrics {
    constructor() {
      this.metrics = {
        paymentsProcessed: 0,
        paymentsFailed: 0,
        averageProcessingTime: 0,
        cacheHitRate: 0,
        databaseQueryCount: 0,
        cacheHits: 0,
        cacheMisses: 0
      };
    }
  
    recordPayment(startTime, success = true) {
      const processingTime = Date.now() - startTime;
      this.metrics.paymentsProcessed++;
      if (!success) this.metrics.paymentsFailed++;
  
      const prevAvg = this.metrics.averageProcessingTime;
      const count = this.metrics.paymentsProcessed;
      this.metrics.averageProcessingTime = (prevAvg * (count - 1) + processingTime) / count;
    }
  
    recordCacheHit(hit) {
      if (hit) this.metrics.cacheHits++;
      else this.metrics.cacheMisses++;
      const total = this.metrics.cacheHits + this.metrics.cacheMisses;
      this.metrics.cacheHitRate = total > 0 ? (this.metrics.cacheHits / total) * 100 : 0;
    }
  
    recordQuery() {
      this.metrics.databaseQueryCount++;
    }
  
    getMetrics() {
      return { ...this.metrics };
    }
  
    reset() {
      Object.keys(this.metrics).forEach(key => {
        this.metrics[key] = key.includes('Rate') ? 0 : 0;
      });
    }
  }
  
  export const paymentMetrics = new PaymentMetrics();