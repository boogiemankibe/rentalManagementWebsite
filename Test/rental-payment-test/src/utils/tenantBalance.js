// src/utils/tenantBalance.js - YOUR LIFE. FIXED. FOREVER.
import Tenant from '../config/tenant.js';
import Invoice from '../config/invoice.js';
import { log, debug, error } from './logger.js';

const BALANCE_CACHE_TTL = 5 * 60 * 1000; // 5 min
const BALANCE_CACHE_MAX_SIZE = 10000;
const BALANCE_BATCH_SIZE = 10;
const balanceCache = new Map();

/**
 * Auto-clean expired entries
 */
function cleanupExpiredCache() {
  const now = Date.now();
  let deleted = 0;
  for (const [key, value] of balanceCache.entries()) {
    if (now - value.timestamp > BALANCE_CACHE_TTL) {
      balanceCache.delete(key);
      deleted++;
    }
    if (balanceCache.size <= BALANCE_CACHE_MAX_SIZE * 0.7) break;
  }
  if (deleted > 0) {
    debug('Cache cleanup', { deleted, remaining: balanceCache.size });
  }
}

/**
 * Get tenant balance — FAST, ACCURATE, CACHED
 */
export async function getTenantBalance(tenantId, forceRecalc = false) {
  const now = Date.now();
  const key = tenantId.toString();

  // Auto-clean
  if (balanceCache.size > BALANCE_CACHE_MAX_SIZE * 0.9) {
    cleanupExpiredCache();
  }

  // Cache hit?
  if (!forceRecalc && balanceCache.has(key)) {
    const cached = balanceCache.get(key);
    if (now - cached.timestamp < BALANCE_CACHE_TTL) {
      debug('Cache HIT', { tenantId, balance: cached.balance });
      return cached.balance;
    }
  }

  try {
    const tenant = await Tenant.findById(tenantId);
    if (!tenant) throw new Error('Tenant not found');

    // REAL CALC: Due - Paid - Credits
    const invoices = await Invoice.find({
      tenant: tenantId,
      status: { $in: ['UNPAID', 'PARTIAL', 'OVERDUE'] }
    });

    const totalDue = invoices.reduce((s, i) => s + i.amount, 0);
    const totalPaid = invoices.reduce((s, i) => s + (i.paidAmount || 0), 0);
    const totalCredits = tenant.credits.reduce((s, c) => s + (c.amount || 0), 0);
    const netBalance = (totalDue - totalPaid) - totalCredits;

    // SAVE TO TENANT
    tenant.balance = netBalance;
    await tenant.save();

    // CACHE IT
    balanceCache.set(key, { balance: netBalance, timestamp: now });

    log('Balance READY', { tenantId, netBalance, invoices: invoices.length });
    return netBalance;
  } catch (err) {
    error('Balance FAILED', { tenantId, err: err.message });
    throw err;
  }
}

/**
 * Batch balances — NO CRASHES
 */
export async function getTenantsBalances(tenantIds, forceRecalc = false) {
  const balances = [];
  for (let i = 0; i < tenantIds.length; i += BALANCE_BATCH_SIZE) {
    const batch = tenantIds.slice(i, i + BALANCE_BATCH_SIZE);
    const promises = batch.map(id => getTenantBalance(id, forceRecalc)
      .then(bal => ({ tenantId: id, balance: bal, success: true }))
      .catch(err => {
        error('Batch fail', { tenantId: id, err: err.message });
        return { tenantId: id, balance: 0, success: false, error: err.message };
      })
    );

    const results = await Promise.allSettled(promises);
    results.forEach(r => r.status === 'fulfilled' && balances.push(r.value));

    if (i + BALANCE_BATCH_SIZE < tenantIds.length) {
      await new Promise(r => setTimeout(r, 50));
    }
  }

  log('BATCH DONE', {
    total: tenantIds.length,
    ok: balances.filter(b => b.success).length
  });
  return balances;
}

/**
 * Clear cache — YOU CONTROL IT
 */
export function clearBalanceCache(tenantId = null) {
  if (tenantId) {
    const key = tenantId.toString();
    if (balanceCache.delete(key)) {
      debug('Cleared ONE', { tenantId });
    }
  } else {
    const before = balanceCache.size;
    balanceCache.clear();
    log('Cleared ALL', { before });
  }
}

/**
 * How big is the cache?
 */
export function getCacheSize() {
  return balanceCache.size;
}