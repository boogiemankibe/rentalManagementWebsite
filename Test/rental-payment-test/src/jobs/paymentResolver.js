// src/jobs/paymentResolver.js
import PaymentTransaction from "../config/paymentTransaction.js";
import ResolutionCase from "../config/resolutionCase.js";
import { PaymentResolutionEngine } from "../services/paymentResolutionEngine.js";
import { log, error } from "../utils/logger.js";
import mongoose from "mongoose";

const resolutionEngine = new PaymentResolutionEngine();

/**
 * Automatically resolve unapplied payments using enhanced resolution engine
 */
export async function autoResolvePayments() {
  log("autoResolvePayments: starting automatic resolution");

  try {
    // Find unapplied payments from the last 7 days
    const sevenDaysAgo = new Date();
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);

    const unappliedPayments = await PaymentTransaction.find({
      status: 'UNAPPLIED',
      receivedAt: { $gte: sevenDaysAgo },
      resolutionMethod: 'pending'
    })
      .populate('landlord')
      .sort({ receivedAt: 1 }) // Oldest first
      .limit(50); // Process in batches

    if (!unappliedPayments.length) {
      log("autoResolvePayments: no unapplied payments found");
      return { resolved: 0, failed: 0, total: 0 };
    }

    let resolvedCount = 0;
    let failedCount = 0;

    for (const payment of unappliedPayments) {
      try {
        const result = await attemptAutoResolution(payment);
        
        if (result.resolved) {
          resolvedCount++;
        } else {
          failedCount++;
        }
      } catch (err) {
        error("Failed to auto-resolve payment", {
          paymentId: payment._id,
          error: err.message
        });
        failedCount++;
      }
    }

    log("autoResolvePayments: completed", {
      resolved: resolvedCount,
      failed: failedCount,
      total: unappliedPayments.length
    });

    return {
      resolved: resolvedCount,
      failed: failedCount,
      total: unappliedPayments.length
    };

  } catch (err) {
    error("autoResolvePayments: fatal error", { error: err.message });
    throw err;
  }
}

async function attemptAutoResolution(payment) {
  // Use the resolution engine to find matches
  const resolutionResult = await resolutionEngine.smartResolvePayment(
    {
      originalAccountRef: payment.originalAccountRef,
      phone: payment.phone,
      amount: payment.amount,
      landlordId: payment.landlord._id
    },
    payment.landlord._id
  );

  if (resolutionResult.status === 'resolved') {
    // Apply the resolution
    await applyAutoResolution(payment, resolutionResult);
    return { resolved: true, method: resolutionResult.method };
  } else {
    // Update resolution case with new attempts
    await updateResolutionCase(payment, resolutionResult.attempts);
    return { resolved: false, attempts: resolutionResult.attempts };
  }
}

async function applyAutoResolution(payment, resolution) {
  const session = await mongoose.startSession();
  session.startTransaction();

  try {
    const { tenant, method, confidence } = resolution;

    // Update payment transaction
    payment.tenant = tenant._id;
    payment.accountRef = tenant.houseNumber;
    payment.resolutionMethod = method;
    payment.resolutionConfidence = confidence;
    payment.status = 'CREDITED'; // Credit to tenant account
    payment.resolvedAt = new Date();

    // Add credit to tenant
    tenant.credits = tenant.credits || [];
    tenant.credits.push({
      amount: payment.amount,
      date: new Date(),
      description: `Auto-resolved payment via ${method}`,
      source: "auto_resolution"
    });

    await tenant.save({ session });
    await payment.save({ session });

    // Close resolution case if exists
    await ResolutionCase.findOneAndUpdate(
      { paymentTransaction: payment._id },
      { 
        status: 'resolved',
        resolvedAt: new Date(),
        resolution: {
          action: 'credited',
          targetTenant: tenant._id,
          notes: `Auto-resolved via ${method} with ${Math.round(confidence * 100)}% confidence`
        }
      },
      { session }
    );

    await session.commitTransaction();
    session.endSession();

    // Update tenant balance
    const updatedBalance = await mongoose.model('Tenant').computeOutstanding(tenant._id);
    await mongoose.model('Tenant').findByIdAndUpdate(tenant._id, { balance: updatedBalance });

    log("Payment auto-resolved successfully", {
      paymentId: payment._id,
      tenantId: tenant._id,
      method,
      confidence: Math.round(confidence * 100)
    });

  } catch (err) {
    await session.abortTransaction();
    session.endSession();
    throw err;
  }
}

async function updateResolutionCase(payment, attempts) {
  try {
    await ResolutionCase.findOneAndUpdate(
      { paymentTransaction: payment._id },
      { 
        $push: {
          resolutionAttempts: {
            $each: attempts.map(attempt => ({
              method: attempt.method,
              confidence: attempt.result.confidence,
              suggestedTenant: attempt.result.tenant?._id,
              suggestedAccountRef: attempt.result.tenant?.houseNumber,
              timestamp: new Date(),
              success: false,
              notes: `Confidence: ${Math.round(attempt.result.confidence * 100)}%`
            }))
          }
        },
        priority: calculatePriority(payment, attempts)
      },
      { upsert: true }
    );
  } catch (err) {
    error("Failed to update resolution case", {
      paymentId: payment._id,
      error: err.message
    });
  }
}

function calculatePriority(payment, attempts) {
  // Higher priority for larger amounts and recent payments
  let priority = 'medium';
  
  if (payment.amount > 10000) {
    priority = 'high';
  }
  
  // Increase priority if we have high-confidence attempts
  const maxConfidence = Math.max(...attempts.map(a => a.result.confidence || 0));
  if (maxConfidence > 0.6) {
    priority = 'high';
  }

  return priority;
}

// Resolve old unapplied payments (older than 30 days)
export async function resolveStalePayments() {
  log("resolveStalePayments: starting stale payment resolution");

  try {
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

    const stalePayments = await PaymentTransaction.find({
      status: 'UNAPPLIED',
      receivedAt: { $lte: thirtyDaysAgo },
      resolutionMethod: 'pending'
    })
      .populate('landlord')
      .sort({ receivedAt: 1 })
      .limit(20);

    if (!stalePayments.length) {
      log("resolveStalePayments: no stale payments found");
      return { processed: 0 };
    }

    let processedCount = 0;

    for (const payment of stalePayments) {
      try {
        // For stale payments, we might want to refund or escalate
        await handleStalePayment(payment);
        processedCount++;
      } catch (err) {
        error("Failed to process stale payment", {
          paymentId: payment._id,
          error: err.message
        });
      }
    }

    log("resolveStalePayments: completed", { processed: processedCount });

    return { processed: processedCount };

  } catch (err) {
    error("resolveStalePayments: fatal error", { error: err.message });
    throw err;
  }
}

async function handleStalePayment(payment) {
  // Mark for manual review with high priority
  await ResolutionCase.findOneAndUpdate(
    { paymentTransaction: payment._id },
    {
      priority: 'critical',
      title: `Stale Unapplied Payment - KES ${payment.amount}`,
      description: `Payment has been unapplied for over 30 days. Requires manual intervention for refund or resolution.`,
      comments: [{
        user: null,
        userModel: 'System',
        message: 'Automatically escalated due to age (30+ days unapplied)',
        timestamp: new Date()
      }]
    },
    { upsert: true }
  );

  log("Stale payment escalated", {
    paymentId: payment._id,
    amount: payment.amount,
    receivedAt: payment.receivedAt
  });
}