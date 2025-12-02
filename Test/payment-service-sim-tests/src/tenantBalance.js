// src/tenantBalance.js - PRODUCTION READY
import Tenant from '../config/tenant.js';
import Invoice from '../config/invoice.js';
import { log, debug, error } from '../utils/logger.js';

const BALANCE_CACHE_TTL = 5 * 60 * 1000; // 5 minutes
const balanceCache = new Map();

export async function getTenantBalance(tenantId, forceRecalc = false) {
  const now = Date.now();
  const cacheKey = tenantId.toString();

  // Cache check
  if (!forceRecalc && balanceCache.has(cacheKey)) {
    const cached = balanceCache.get(cacheKey);
    if (now - cached.timestamp < BALANCE_CACHE_TTL) {
      debug('Used cached tenant balance', {
        tenantId,
        balance: cached.balance,
        cacheAge: `${Math.round((now - cached.timestamp) / 1000)}s`
      });
      return cached.balance;
    }
  }

  try {
    const tenant = await Tenant.findById(tenantId);
    if (!tenant) throw new Error('Tenant not found');

    // FIXED: Only calculate from unpaid invoices
    const invoices = await Invoice.find({ 
      tenant: tenantId,
      status: { $in: ['UNPAID', 'PARTIAL', 'OVERDUE'] } // 🎯 CRITICAL FIX
    });

    let totalDue = 0;
    let totalPaid = 0;

    for (const inv of invoices) {
      totalDue += inv.amount;
      totalPaid += (inv.paidAmount || 0);
    }

    const totalCredits = tenant.credits.reduce((sum, c) => sum + (c.amount || 0), 0);
    const netBalance = (totalDue - totalPaid) - totalCredits;

    // Update tenant cache
    tenant.balance = netBalance;
    await tenant.save();

    // Update memory cache
    balanceCache.set(cacheKey, {
      balance: netBalance,
      timestamp: now
    });

    log('Calculated tenant balance', {
      tenantId,
      netBalance,
      invoices: invoices.length,
      totalDue,
      totalPaid,
      totalCredits
    });

    return netBalance;

  } catch (err) {
    error('getTenantBalance failed', { tenantId, err: err.message });
    throw err;
  }
}

// Cache cleanup utility
export function clearBalanceCache() {
  const beforeSize = balanceCache.size;
  balanceCache.clear();
  log('Balance cache cleared', { cacheSizeBefore: beforeSize });
}