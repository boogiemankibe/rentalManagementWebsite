// src/utils/logger.js - MINOR ENHANCEMENTS
import winston from "winston";
import { format } from "winston";

const { combine, timestamp, json, errors, metadata, colorize, printf } = format;

// Custom format for console output
const consoleFormat = printf(({ level, message, timestamp, stack, ...meta }) => {
  const metaString = Object.keys(meta).length ? `\n${JSON.stringify(meta, null, 2)}` : '';
  const stackString = stack ? `\n${stack}` : '';
  return `${timestamp} [${level}]: ${message}${metaString}${stackString}`;
});

// 🚨 ENHANCEMENT: Add request ID tracking for distributed systems
const requestId = format((info) => {
  info.requestId = global.requestId || 'system';
  return info;
});

const logger = winston.createLogger({
  level: process.env.LOG_LEVEL || "info",
  format: combine(
    errors({ stack: true }),
    timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
    requestId(), // 🚨 ADDED: Request tracking
    metadata({ fillExcept: ['message', 'level', 'timestamp', 'stack', 'requestId'] }),
    json()
  ),
  transports: [
    new winston.transports.Console({
      format: combine(
        colorize(),
        timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
        consoleFormat
      ),
      level: process.env.NODE_ENV === 'production' ? 'info' : 'debug'
    }),
    new winston.transports.File({ 
      filename: "logs/error.log", 
      level: "error",
      maxsize: 10 * 1024 * 1024,
      maxFiles: 5
    }),
    new winston.transports.File({ 
      filename: "logs/combined.log",
      maxsize: 10 * 1024 * 1024,
      maxFiles: 5
    }),
    // 🚨 ENHANCEMENT: Separate payment logs for auditing
    new winston.transports.File({ 
      filename: "logs/payments.log", 
      level: "info",
      maxsize: 10 * 1024 * 1024,
      maxFiles: 10,
      format: combine(
        timestamp(),
        printf(({ timestamp, level, message, meta }) => {
          return JSON.stringify({
            timestamp,
            level,
            message,
            ...meta,
            service: 'payment-processing'
          });
        })
      )
    })
  ],
  exceptionHandlers: [
    new winston.transports.Console({
      format: combine(colorize(), consoleFormat)
    }),
    new winston.transports.File({ 
      filename: "logs/exceptions.log",
      maxsize: 10 * 1024 * 1024
    })
  ],
  rejectionHandlers: [
    new winston.transports.Console({
      format: combine(colorize(), consoleFormat)
    }),
    new winston.transports.File({ 
      filename: "logs/rejections.log",
      maxsize: 10 * 1024 * 1024
    })
  ],
  exitOnError: false
});

// 🚨 ENHANCEMENT: Structured logging for payment events
export const paymentLog = (transactionId, event, meta = {}) => {
  logger.info(`Payment ${event}`, { 
    meta: { 
      transactionId, 
      event, 
      ...meta 
    } 
  });
};

export const resolutionLog = (paymentData, attempt, result) => {
  logger.debug('Resolution attempt', {
    meta: {
      originalAccountRef: paymentData.originalAccountRef,
      phone: paymentData.phone?.slice(-4) + '***', // Partial masking
      amount: paymentData.amount,
      method: attempt.method,
      confidence: result.confidence,
      success: result.confidence >= 0.7
    }
  });
};

// Keep your existing convenience methods...
export const log = (message, meta = {}) => {
  if (typeof message === "string") {
    logger.info(message, { meta });
  } else {
    logger.info("log", { meta: message });
  }
};

export const error = (message, meta = {}) => {
  if (typeof message === "string") {
    logger.error(message, { meta });
  } else {
    logger.error("error", { meta: message });
  }
};

export const warn = (message, meta = {}) => {
  if (typeof message === "string") {
    logger.warn(message, { meta });
  } else {
    logger.warn("warn", { meta: message });
  }
};

export const debug = (message, meta = {}) => {
  if (typeof message === "string") {
    logger.debug(message, { meta });
  } else {
    logger.debug("debug", { meta: message });
  }
};

// Request logging middleware
export const requestLogger = (req, res, next) => {
  const start = Date.now();
  
  // Log the request
  debug("Incoming request", {
    method: req.method,
    url: req.url,
    query: req.query,
    body: req.body && Object.keys(req.body).length > 0 ? req.body : undefined,
    user: req.user?.id,
    ip: req.ip,
    userAgent: req.get('User-Agent')
  });

  // Capture response
  const originalSend = res.send;
  res.send = function(data) {
    const duration = Date.now() - start;
    
    const logData = {
      method: req.method,
      url: req.url,
      statusCode: res.statusCode,
      duration: `${duration}ms`,
      user: req.user?.id,
      responseSize: data?.length || 0
    };

    if (duration > 1000) {
      warn("Slow request", logData);
    } else if (res.statusCode >= 400) {
      error("Request error", logData);
    } else {
      debug("Request completed", logData);
    }

    originalSend.call(this, data);
  };

  next();
};

export default logger;