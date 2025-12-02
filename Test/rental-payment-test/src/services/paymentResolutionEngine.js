// src/services/paymentResolutionEngine.js - PRODUCTION ENHANCED
import PaymentTransaction from "../config/paymentTransaction.js";
import Tenant from "../config/tenant.js";
import { log, error, warn, resolutionLog } from "../utils/logger.js";

export class PaymentResolutionEngine {
  constructor() {
    this.confidenceThreshold = 0.7;
    this.maxAutoAttempts = 3;
  }

  async smartResolvePayment(paymentData, landlordId) {
    const resolutionAttempts = [];
    const { originalAccountRef, phone, amount } = paymentData;

    log("Starting payment resolution", {
      originalAccountRef,
      phone: phone ? phone.slice(-4) + '***' : 'none',
      amount,
      landlordId
    });

    // Attempt 1 - Direct house number matching
    const directMatch = await this.directHouseNumberMatch(originalAccountRef, landlordId);
    resolutionAttempts.push({ method: 'direct_house', result: directMatch });
    resolutionLog(paymentData, { method: 'direct_house' }, directMatch);

    if (directMatch.confidence >= this.confidenceThreshold) {
      log("Resolution: Direct match successful", {
        houseNumber: directMatch.tenant.houseNumber,
        confidence: directMatch.confidence
      });
      return {
        status: 'resolved',
        tenant: directMatch.tenant,
        method: 'direct_match',
        resolvedAccountRef: directMatch.tenant.houseNumber,
        confidence: directMatch.confidence,
        attempts: resolutionAttempts
      };
    }

    // Attempt 2 - Fuzzy matching with improved algorithm
    const fuzzyMatch = await this.fuzzyHouseNumberMatch(originalAccountRef, landlordId);
    resolutionAttempts.push({ method: 'fuzzy_house', result: fuzzyMatch });
    resolutionLog(paymentData, { method: 'fuzzy_house' }, fuzzyMatch);

    if (fuzzyMatch.confidence >= this.confidenceThreshold) {
      log("Resolution: Fuzzy match successful", {
        original: originalAccountRef,
        resolved: fuzzyMatch.tenant.houseNumber,
        confidence: fuzzyMatch.confidence.toFixed(2)
      });
      return {
        status: 'resolved',
        tenant: fuzzyMatch.tenant,
        method: 'fuzzy_auto',
        resolvedAccountRef: fuzzyMatch.tenant.houseNumber,
        confidence: fuzzyMatch.confidence,
        alternatives: fuzzyMatch.alternatives,
        attempts: resolutionAttempts
      };
    }

    // Attempt 3 - Phone matching with better normalization
    if (phone) {
      const phoneMatch = await this.enhancedPhoneNumberMatch(phone, landlordId);
      resolutionAttempts.push({ method: 'phone', result: phoneMatch });
      resolutionLog(paymentData, { method: 'phone' }, phoneMatch);

      if (phoneMatch.confidence >= this.confidenceThreshold) {
        log("Resolution: Phone match successful", {
          phone: phone.slice(-4) + '***',
          houseNumber: phoneMatch.tenant.houseNumber,
          confidence: phoneMatch.confidence.toFixed(2)
        });
        return {
          status: 'resolved',
          tenant: phoneMatch.tenant,
          method: 'phone_auto',
          resolvedAccountRef: phoneMatch.tenant.houseNumber,
          confidence: phoneMatch.confidence,
          note: phoneMatch.note,
          attempts: resolutionAttempts
        };
      }
    }

    // Attempt 4 - Payment pattern matching
    const patternMatch = await this.paymentPatternMatch(paymentData, landlordId);
    resolutionAttempts.push({ method: 'pattern', result: patternMatch });
    resolutionLog(paymentData, { method: 'pattern' }, patternMatch);

    if (patternMatch.confidence >= this.confidenceThreshold) {
      log("Resolution: Pattern match successful", {
        confidence: patternMatch.confidence.toFixed(2),
        basedOnPayments: patternMatch.basedOnPayments
      });
      return {
        status: 'resolved',
        tenant: patternMatch.tenant,
        method: 'pattern_auto',
        resolvedAccountRef: patternMatch.tenant.houseNumber,
        confidence: patternMatch.confidence,
        attempts: resolutionAttempts
      };
    }

    // Attempt 5 - Amount-based matching
    const amountMatch = await this.amountBasedMatch(amount, landlordId);
    resolutionAttempts.push({ method: 'amount', result: amountMatch });
    resolutionLog(paymentData, { method: 'amount' }, amountMatch);

    if (amountMatch.confidence >= this.confidenceThreshold) {
      log("Resolution: Amount match successful", {
        amount,
        houseNumber: amountMatch.tenant.houseNumber,
        confidence: amountMatch.confidence.toFixed(2)
      });
      return {
        status: 'resolved',
        tenant: amountMatch.tenant,
        method: 'amount_auto',
        resolvedAccountRef: amountMatch.tenant.houseNumber,
        confidence: amountMatch.confidence,
        attempts: resolutionAttempts
      };
    }

    // Final resolution summary
    warn("Resolution: All automatic attempts failed", {
      originalAccountRef,
      attempts: resolutionAttempts.length,
      maxConfidence: Math.max(...resolutionAttempts.map(a => a.result.confidence))
    });

    return {
      status: 'needs_manual_review',
      attempts: resolutionAttempts,
      summary: {
        totalAttempts: resolutionAttempts.length,
        maxConfidence: Math.max(...resolutionAttempts.map(a => a.result.confidence)),
        bestMethod: resolutionAttempts.reduce((best, current) =>
          current.result.confidence > best.result.confidence ? current : best
        ).method
      }
    };
  }

  // DIRECT HOUSE NUMBER MATCH (MISSING BEFORE)
  async directHouseNumberMatch(originalAccountRef, landlordId) {
    const cleanRef = originalAccountRef?.trim().toUpperCase();
    if (!cleanRef) return { confidence: 0 };

    const tenant = await Tenant.findOne({
      landlord: landlordId,
      status: 'active',
      houseNumber: cleanRef
    }).lean();

    if (tenant) {
      return { tenant, confidence: 1.0 };
    }

    return { confidence: 0 };
  }

  // FUZZY HOUSE NUMBER MATCH (MISSING BEFORE)
  async fuzzyHouseNumberMatch(originalAccountRef, landlordId) {
    const cleanRef = originalAccountRef?.trim().toUpperCase();
    if (!cleanRef) return { confidence: 0 };

    const tenants = await Tenant.find({
      landlord: landlordId,
      status: 'active'
    }).lean();

    const results = tenants.map(t => {
      const tHouse = t.houseNumber.toUpperCase();
      let score = 0;

      if (tHouse.includes(cleanRef) || cleanRef.includes(tHouse)) {
        score = 0.9;
      } else {
        const distance = this.levenshteinDistance(cleanRef, tHouse);
        const maxLen = Math.max(cleanRef.length, tHouse.length);
        if (maxLen > 0) {
          const similarity = 1 - (distance / maxLen);
          if (similarity > 0.7) score = similarity;
        }
      }

      return { tenant: t, confidence: score };
    }).filter(r => r.confidence > 0.6);

    if (results.length === 0) return { confidence: 0 };

    results.sort((a, b) => b.confidence - a.confidence);
    const best = results[0];

    return {
      tenant: best.tenant,
      confidence: best.confidence,
      alternatives: results.slice(1, 3).map(r => ({
        houseNumber: r.tenant.houseNumber,
        confidence: r.confidence
      }))
    };
  }

  // Levenshtein Distance Helper
  levenshteinDistance(a, b) {
    const matrix = Array(b.length + 1).fill().map(() => Array(a.length + 1).fill(0));

    for (let i = 0; i <= a.length; i++) matrix[0][i] = i;
    for (let j = 0; j <= b.length; j++) matrix[j][0] = j;

    for (let j = 1; j <= b.length; j++) {
      for (let i = 1; i <= a.length; i++) {
        const indicator = a[i - 1] === b[j - 1] ? 0 : 1;
        matrix[j][i] = Math.min(
          matrix[j][i - 1] + 1,
          matrix[j - 1][i] + 1,
          matrix[j - 1][i - 1] + indicator
        );
      }
    }
    return matrix[b.length][a.length];
  }

  // ENHANCED PHONE NUMBER MATCH
  async enhancedPhoneNumberMatch(phone, landlordId) {
    if (!phone) return { confidence: 0 };

    const normalizedNumbers = this.normalizePhoneMultipleFormats(phone);
    const tenants = await Tenant.find({
      landlord: landlordId,
      status: 'active',
      $or: normalizedNumbers.map(normalized => ({
        $or: [
          { phone: normalized },
          { alternatePhone: normalized }
        ]
      }))
    }).lean();

    if (tenants.length === 1) {
      return { tenant: tenants[0], confidence: 0.95 };
    } else if (tenants.length > 1) {
      const recentPayment = await PaymentTransaction.findOne({
        tenant: { $in: tenants.map(t => t._id) },
        status: { $in: ['APPLIED', 'CREDITED'] }
      }).sort({ receivedAt: -1 });

      if (recentPayment) {
        const recentTenant = tenants.find(t => t._id.toString() === recentPayment.tenant.toString());
        return {
          tenant: recentTenant,
          confidence: 0.8,
          note: 'multiple_matches_recent_activity'
        };
      }
      return {
        tenant: tenants[0],
        confidence: 0.7,
        note: 'multiple_matches'
      };
    }
    return { confidence: 0 };
  }

  // MULTIPLE PHONE FORMAT NORMALIZATION
  normalizePhoneMultipleFormats(phone) {
    const clean = phone.replace(/\D/g, '');
    const formats = new Set();

    if (clean.length === 9 && clean.startsWith('7')) formats.add(`254${clean}`);
    if (clean.length === 10 && clean.startsWith('07')) formats.add(`254${clean.slice(1)}`);
    if (clean.length === 12 && clean.startsWith('254')) formats.add(clean);
    if (clean.length === 9) formats.add(`0${clean}`);
    formats.add(clean);

    return Array.from(formats);
  }

  // PAYMENT PATTERN MATCH
  async paymentPatternMatch(paymentData, landlordId) {
    const { phone, originalAccountRef } = paymentData;
    const recentPayments = await PaymentTransaction.find({
      landlord: landlordId,
      $or: [
        { phone: phone },
        { originalAccountRef: originalAccountRef }
      ],
      status: { $in: ['APPLIED', 'CREDITED'] },
      receivedAt: { $gte: new Date(Date.now() - 90 * 24 * 60 * 60 * 1000) }
    }).sort({ receivedAt: -1 }).limit(10).populate('tenant');

    if (recentPayments.length > 0) {
      const tenantCounts = {};
      recentPayments.forEach(payment => {
        if (payment.tenant) {
          const tenantId = payment.tenant._id.toString();
          tenantCounts[tenantId] = (tenantCounts[tenantId] || 0) + 1;
        }
      });

      const mostCommon = Object.entries(tenantCounts)
        .sort(([,a], [,b]) => b - a)[0];

      if (mostCommon && mostCommon[1] >= 2) {
        const tenant = await Tenant.findById(mostCommon[0]);
        return {
          tenant,
          confidence: Math.min(0.9, 0.5 + (mostCommon[1] * 0.1)),
          basedOnPayments: mostCommon[1]
        };
      }
    }
    return { confidence: 0 };
  }

  // AMOUNT-BASED MATCH
  async amountBasedMatch(amount, landlordId) {
    const tenants = await Tenant.find({
      landlord: landlordId,
      status: 'active',
      monthlyRent: {
        $gte: amount * 0.9,
        $lte: amount * 1.1
      }
    }).lean();

    if (tenants.length === 1) {
      return { tenant: tenants[0], confidence: 0.8 };
    } else if (tenants.length > 1) {
      const recentPayments = await PaymentTransaction.find({
        landlord: landlordId,
        tenant: { $in: tenants.map(t => t._id) },
        status: { $in: ['APPLIED', 'CREDITED'] }
      })
        .sort({ receivedAt: -1 })
        .limit(1)
        .populate('tenant');

      if (recentPayments.length > 0) {
        return { tenant: recentPayments[0].tenant, confidence: 0.7 };
      }
    }
    return { confidence: 0 };
  }
}