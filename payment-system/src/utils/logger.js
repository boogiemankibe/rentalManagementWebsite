// src/utils/logger.js
import winston from 'winston';

const logger = winston.createLogger({
  level: process.env.LOG_LEVEL || 'info',
  format: winston.format.combine(
    winston.format.colorize(),
    winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
    winston.format.printf(({ timestamp, level, message, ...meta }) => {
      const metaString = Object.keys(meta).length ? `\n${JSON.stringify(meta, null, 2)}` : '';
      return `${timestamp} [${level}]: ${message}${metaString}`;
    })
  ),
  transports: [
    new winston.transports.Console()
  ]
});

export const log = (...args) => {
  if (args.length === 1 && typeof args[0] === 'string') {
    logger.info(args[0]);
  } else if (args.length === 2 && typeof args[0] === 'string') {
    logger.info(args[0], { meta: args[1] });
  } else {
    logger.info('log', { meta: args });
  }
};

export const error = (...args) => {
  if (args.length === 1 && typeof args[0] === 'string') {
    logger.error(args[0]);
  } else if (args.length === 2 && typeof args[0] === 'string') {
    logger.error(args[0], { meta: args[1] });
  } else {
    logger.error('error', { meta: args });
  }
};

export const warn = (...args) => {
  if (args.length === 1 && typeof args[0] === 'string') {
    logger.warn(args[0]);
  } else if (args.length === 2 && typeof args[0] === 'string') {
    logger.warn(args[0], { meta: args[1] });
  } else {
    logger.warn('warn', { meta: args });
  }
};

export const debug = (...args) => {
  if (args.length === 1 && typeof args[0] === 'string') {
    logger.debug(args[0]);
  } else if (args.length === 2 && typeof args[0] === 'string') {
    logger.debug(args[0], { meta: args[1] });
  } else {
    logger.debug('debug', { meta: args });
  }
};

export default logger;