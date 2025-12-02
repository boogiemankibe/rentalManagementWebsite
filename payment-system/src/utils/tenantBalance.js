// src/utils/tenantBalance.js
import Tenant from '../config/tenant.js';
import Invoice from '../config/invoice.js';
import { log, debug, error } from './logger.js';

const BALANCE_CACHE_TTL = 5 * 60 * 1000; // 5 minutes
const BALANCE_CACHE_MAX_SIZE = 10000;
const balanceCache = new Map();

function cleanupExpiredCache() {
  const now = Date.now();
  let deletedCount = 0;
  
  for (const [key, value] of balanceCache.entries()) {
    if (now - value.timestamp > BALANCE_CACHE_TTL) {
      balanceCache.delete(key);
      deletedCount++;
    }
    
    if (balanceCache.size <= BALANCE_CACHE_MAX_SIZE * 0.7) {
      break;
    }
  }
  
  if (deletedCount > 0) {
    debug('Cache cleanup completed', {
      deletedEntries: deletedCount,
      remainingSize: balanceCache.size
    });
  }
}

export async function getTenantBalance(tenantId, forceRecalc = false) {
  const now = Date.now();
  const cacheKey = tenantId.toString();

  // Clean cache if approaching limit
  if (balanceCache.size > BALANCE_CACHE_MAX_SIZE * 0.9) {
    cleanupExpiredCache();
  }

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

    // Calculate from UNPAID invoices only
    const invoices = await Invoice.find({ 
      tenant: tenantId,
      status: { $in: ['UNPAID', 'PARTIAL', 'OVERDUE'] }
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

// Batch processing with concurrency control
export async function getTenantsBalances(tenantIds, forceRecalc = false) {
  const BATCH_SIZE = 10;
  const balances = [];
  
  for (let i = 0; i < tenantIds.length; i += BATCH_SIZE) {
    const batch = tenantIds.slice(i, i + BATCH_SIZE);
    
    const batchPromises = batch.map(async (tenantId) => {
      try {
        const balance = await getTenantBalance(tenantId, forceRecalc);
        return { tenantId, balance, success: true };
      } catch (err) {
        error('Failed to get balance for tenant in batch', { 
          tenantId, 
          err: err.message 
        });
        return { tenantId, balance: 0, success: false, error: err.message };
      }
    });
    
    const batchResults = await Promise.allSettled(batchPromises);
    
    batchResults.forEach(result => {
      if (result.status === 'fulfilled') {
        balances.push(result.value);
      }
    });
    
    // Small delay between batches
    if (i + BATCH_SIZE < tenantIds.length) {
      await new Promise(resolve => setTimeout(resolve, 50));
    }
  }
  
  log('Batch balance processing completed', {
    totalTenants: tenantIds.length,
    successful: balances.filter(b => b.success).length,
    failed: balances.filter(b => !b.success).length
  });
  
  return balances;
}

export function clearBalanceCache() {
  const beforeSize = balanceCache.size;
  balanceCache.clear();
  log('Balance cache cleared', { cacheSizeBefore: beforeSize });
}