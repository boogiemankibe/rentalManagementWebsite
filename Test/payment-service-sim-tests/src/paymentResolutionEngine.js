// src/services/paymentResolutionEngine.js
import PaymentTransaction from "../config/paymentTransaction.js";
import Tenant from "../config/tenant.js";
import { log, error, warn } from "../utils/logger.js"; // ← Now valid

export class PaymentResolutionEngine {
  constructor() {
    this.confidenceThreshold = 0.7;
    this.maxAutoAttempts = 3;
  }

  async smartResolvePayment(paymentData, landlordId) {
    const resolutionAttempts = [];
    const { originalAccountRef, phone, amount } = paymentData;

    // Attempt 1: Direct house number matching (exact)
    const directMatch = await this.directHouseNumberMatch(originalAccountRef, landlordId);
    resolutionAttempts.push({ method: 'direct_house', result: directMatch });
    if (directMatch.confidence >= this.confidenceThreshold) {
      return {
        status: 'resolved',
        tenant: directMatch.tenant,
        method: 'direct_match',
        resolvedAccountRef: directMatch.tenant.houseNumber,
        confidence: directMatch.confidence
      };
    }

    // Attempt 2: Fuzzy house number matching
    const fuzzyMatch = await this.fuzzyHouseNumberMatch(originalAccountRef, landlordId);
    resolutionAttempts.push({ method: 'fuzzy_house', result: fuzzyMatch });
    if (fuzzyMatch.confidence >= this.confidenceThreshold) {
      return {
        status: 'resolved',
        tenant: fuzzyMatch.tenant,
        method: 'fuzzy_auto',
        resolvedAccountRef: fuzzyMatch.tenant.houseNumber,
        confidence: fuzzyMatch.confidence,
        alternatives: fuzzyMatch.alternatives
      };
    }

    // Attempt 3: Phone number matching with normalization
    if (phone) {
      const phoneMatch = await this.phoneNumberMatch(phone, landlordId);
      resolutionAttempts.push({ method: 'phone', result: phoneMatch });
      if (phoneMatch.confidence >= this.confidenceThreshold) {
        return {
          status: 'resolved',
          tenant: phoneMatch.tenant,
          method: 'phone_auto',
          resolvedAccountRef: phoneMatch.tenant.houseNumber,
          confidence: phoneMatch.confidence,
          note: phoneMatch.note
        };
      }
    }

    // Attempt 4: Recent payment pattern matching
    const patternMatch = await this.paymentPatternMatch(paymentData, landlordId);
    resolutionAttempts.push({ method: 'pattern', result: patternMatch });
    if (patternMatch.confidence >= this.confidenceThreshold) {
      return {
        status: 'resolved',
        tenant: patternMatch.tenant,
        method: 'pattern_auto',
        resolvedAccountRef: patternMatch.tenant.houseNumber,
        confidence: patternMatch.confidence
      };
    }

    // Attempt 5: Amount-based matching
    const amountMatch = await this.amountBasedMatch(amount, landlordId);
    resolutionAttempts.push({ method: 'amount', result: amountMatch });
    if (amountMatch.confidence >= this.confidenceThreshold) {
      return {
        status: 'resolved',
        tenant: amountMatch.tenant,
        method: 'amount_auto',
        resolvedAccountRef: amountMatch.tenant.houseNumber,
        confidence: amountMatch.confidence
      };
    }

    return {
      status: 'needs_manual_review',
      attempts: resolutionAttempts
    };
  }

  async directHouseNumberMatch(accountRef, landlordId) {
    if (!accountRef) return { confidence: 0 };
    const tenant = await Tenant.findOne({
      landlord: landlordId,
      houseNumber: accountRef,
      status: 'active'
    }).lean();
    return {
      tenant,
      confidence: tenant ? 1.0 : 0
    };
  }

  async fuzzyHouseNumberMatch(accountRef, landlordId) {
    if (!accountRef) return { confidence: 0 };
    const tenants = await Tenant.find({
      landlord: landlordId,
      status: 'active'
    }).lean();

    const matches = tenants.map(tenant => {
      const similarity = this.calculateSimilarity(accountRef, tenant.houseNumber);
      return { tenant, similarity };
    }).filter(match => match.similarity > 0.3)
      .sort((a, b) => b.similarity - a.similarity);

    if (matches.length > 0) {
      const bestMatch = matches[0];
      return {
        tenant: bestMatch.tenant,
        confidence: bestMatch.similarity,
        alternatives: matches.slice(1, 3).map(m => ({
          tenant: m.tenant,
          confidence: m.similarity
        }))
      };
    }
    return { confidence: 0 };
  }

  calculateSimilarity(str1, str2) {
    if (!str1 || !str2) return 0;
    const cleanStr1 = str1.replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
    const cleanStr2 = str2.replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
    if (cleanStr1 === cleanStr2) return 1.0;

    const distance = this.levenshteinDistance(cleanStr1, cleanStr2);
    const maxLength = Math.max(cleanStr1.length, cleanStr2.length);
    const similarity = 1 - distance / maxLength;

    if (cleanStr1.includes(cleanStr2) || cleanStr2.includes(cleanStr1)) {
      return Math.min(1.0, similarity + 0.3);
    }
    return similarity;
  }

  levenshteinDistance(a, b) {
    const matrix = [];
    for (let i = 0; i <= b.length; i++) matrix[i] = [i];
    for (let j = 0; j <= a.length; j++) matrix[0][j] = j;
    for (let i = 1; i <= b.length; i++) {
      for (let j = 1; j <= a.length; j++) {
        matrix[i][j] = b[i - 1] === a[j - 1]
          ? matrix[i - 1][j - 1]
          : Math.min(
              matrix[i - 1][j - 1] + 1,
              matrix[i][j - 1] + 1,
              matrix[i - 1][j] + 1
            );
      }
    }
    return matrix[b.length][a.length];
  }

  async phoneNumberMatch(phone, landlordId) {
    if (!phone) return { confidence: 0 };
    const cleanPhone = phone.replace(/\D/g, '').slice(-9);
    const tenants = await Tenant.find({
      landlord: landlordId,
      status: 'active',
      $or: [
        { phone: { $regex: cleanPhone + '$' } },
        { phone: { $regex: '0' + cleanPhone + '$' } },
        { phone: { $regex: '254' + cleanPhone + '$' } }
      ]
    }).lean();

    if (tenants.length === 1) {
      return { tenant: tenants[0], confidence: 0.9 };
    } else if (tenants.length > 1) {
      return { tenant: tenants[0], confidence: 0.7, note: 'multiple_matches' };
    }
    return { confidence: 0 };
  }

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
          confidence: Math.min(0.9, 0.5 + (mostCommon[1] * 0.1))
        };
      }
    }
    return { confidence: 0 };
  }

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