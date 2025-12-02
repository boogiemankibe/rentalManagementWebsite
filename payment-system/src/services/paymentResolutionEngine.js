// src/services/PaymentResolutionEngine.js - FINAL MERGED & UNSTOPPABLE
import PaymentTransaction from "../config/paymentTransaction.js";
import Tenant from "../config/tenant.js";
import { log, error, warn, resolutionLog } from "../utils/logger.js";

export class PaymentResolutionEngine {
  constructor() {
    this.confidenceThreshold = 0.7;
    this.maxAutoAttempts = 5;
  }

  /**
   * Smart payment resolver: 5-layer AI with confidence scoring
   */
  async smartResolvePayment(paymentData, landlordId) {
    const resolutionAttempts = [];
    const { originalAccountRef, phone, amount } = paymentData;

    log("Starting payment resolution", {
      originalAccountRef,
      phone: phone ? phone.slice(-4) + '***' : 'none',
      amount,
      landlordId
    });

    // === ATTEMPT 1: Direct House Match ===
    const directMatch = await this.directHouseNumberMatch(originalAccountRef, landlordId);
    resolutionAttempts.push({ method: 'direct_house', confidence: directMatch.confidence });
    resolutionLog(paymentData, { method: 'direct_house' }, directMatch);

    if (directMatch.confidence === 1.0) {
      return this.successResponse(directMatch.tenant, 'direct_match', directMatch.confidence, resolutionAttempts);
    }

    // === ATTEMPT 2: Fuzzy House Match ===
    const fuzzyMatch = await this.fuzzyHouseNumberMatch(originalAccountRef, landlordId);
    resolutionAttempts.push({ method: 'fuzzy_house', confidence: fuzzyMatch.confidence });
    resolutionLog(paymentData, { method: 'fuzzy_house' }, fuzzyMatch);

    if (fuzzyMatch.confidence >= this.confidenceThreshold) {
      return this.successResponse(fuzzyMatch.tenant, 'fuzzy_auto', fuzzyMatch.confidence, resolutionAttempts, { alternatives: fuzzyMatch.alternatives });
    }

    // === ATTEMPT 3: Phone Match (MULTI-FORMAT) ===
    if (phone) {
      const phoneMatch = await this.enhancedPhoneNumberMatch(phone, landlordId);
      resolutionAttempts.push({ method: 'phone', confidence: phoneMatch.confidence });
      resolutionLog(paymentData, { method: 'phone' }, phoneMatch);

      if (phoneMatch.confidence >= this.confidenceThreshold) {
        return this.successResponse(phoneMatch.tenant, 'phone_auto', phoneMatch.confidence, resolutionAttempts, { note: phoneMatch.note });
      }
    }

    // === ATTEMPT 4: Payment Pattern (History) ===
    const patternMatch = await this.paymentPatternMatch(paymentData, landlordId);
    resolutionAttempts.push({ method: 'pattern', confidence: patternMatch.confidence });
    resolutionLog(paymentData, { method: 'pattern' }, patternMatch);

    if (patternMatch.confidence >= this.confidenceThreshold) {
      return this.successResponse(patternMatch.tenant, 'pattern_auto', patternMatch.confidence, resolutionAttempts);
    }

    // === ATTEMPT 5: Amount Match ===
    const amountMatch = await this.amountBasedMatch(amount, landlordId);
    resolutionAttempts.push({ method: 'amount', confidence: amountMatch.confidence });
    resolutionLog(paymentData, { method: 'amount' }, amountMatch);

    if (amountMatch.confidence >= this.confidenceThreshold) {
      return this.successResponse(amountMatch.tenant, 'amount_auto', amountMatch.confidence, resolutionAttempts);
    }

    // === FINAL: Needs Manual Review ===
    warn("Resolution failed - sending to manual review", {
      originalAccountRef,
      attempts: resolutionAttempts.length,
      maxConfidence: Math.max(...resolutionAttempts.map(a => a.confidence))
    });

    return {
      status: 'needs_manual_review',
      attempts: resolutionAttempts,
      summary: {
        totalAttempts: resolutionAttempts.length,
        maxConfidence: Math.max(...resolutionAttempts.map(a => a.confidence)),
        bestMethod: resolutionAttempts.reduce((best, curr) => 
          curr.confidence > best.confidence ? curr : best
        ).method
      }
    };
  }

  // === SUCCESS HELPER ===
  successResponse(tenant, method, confidence, attempts, extra = {}) {
    log(`Resolution SUCCESS: ${method}`, { houseNumber: tenant.houseNumber, confidence });
    return {
      status: 'resolved',
      tenant,
      method,
      resolvedAccountRef: tenant.houseNumber,
      confidence,
      attempts,
      ...extra
    };
  }

  // === MATCHING METHODS ===
  async directHouseNumberMatch(accountRef, landlordId) {
    if (!accountRef) return { confidence: 0 };
    const tenant = await Tenant.findOne({ landlord: landlordId, houseNumber: accountRef, status: 'active' }).lean();
    return { tenant, confidence: tenant ? 1.0 : 0 };
  }

  async fuzzyHouseNumberMatch(accountRef, landlordId) {
    if (!accountRef) return { confidence: 0, alternatives: [] };
    const tenants = await Tenant.find({ landlord: landlordId, status: 'active' }).lean();
    const matches = tenants.map(t => ({
      tenant: t,
      similarity: this.calculateSimilarity(accountRef, t.houseNumber)
    })).filter(m => m.similarity > 0.3).sort((a, b) => b.similarity - a.similarity);

    if (matches.length === 0) return { confidence: 0, alternatives: [] };
    return {
      tenant: matches[0].tenant,
      confidence: matches[0].similarity,
      alternatives: matches.slice(1, 4).map(m => ({
        tenant: m.tenant,
        confidence: m.similarity,
        houseNumber: m.tenant.houseNumber
      }))
    };
  }

  async enhancedPhoneNumberMatch(phone, landlordId) {
    if (!phone) return { confidence: 0 };
    const formats = this.normalizePhoneMultipleFormats(phone);
    const tenants = await Tenant.find({
      landlord: landlordId,
      status: 'active',
      $or: formats.flatMap(f => [
        { phone: f },
        { alternatePhone: f }
      ])
    }).lean();

    if (tenants.length === 1) return { tenant: tenants[0], confidence: 0.95 };
    if (tenants.length > 1) {
      const recent = await PaymentTransaction.findOne({
        tenant: { $in: tenants.map(t => t._id) },
        status: { $in: ['APPLIED', 'CREDITED'] }
      }).sort({ receivedAt: -1 }).populate('tenant');
      if (recent?.tenant) {
        return { tenant: recent.tenant, confidence: 0.85, note: 'recent_activity' };
      }
      return { tenant: tenants[0], confidence: 0.7, note: 'multiple_matches' };
    }
    return { confidence: 0 };
  }

  normalizePhoneMultipleFormats(phone) {
    const clean = phone.replace(/\D/g, '');
    const formats = new Set();
    if (clean.length === 9 && clean.startsWith('7')) formats.add(`254${clean}`);
    if (clean.length === 10 && clean.startsWith('0')) formats.add(`254${clean.slice(1)}`);
    if (clean.length === 12 && clean.startsWith('254')) formats.add(clean);
    if (clean.length === 9) formats.add(`0${clean}`);
    formats.add(clean);
    return Array.from(formats);
  }

  async paymentPatternMatch(paymentData, landlordId) {
    const { phone, originalAccountRef } = paymentData;
    const recent = await PaymentTransaction.find({
      landlord: landlordId,
      $or: [{ phone }, { originalAccountRef }],
      status: { $in: ['APPLIED', 'CREDITED'] },
      receivedAt: { $gte: new Date(Date.now() - 90 * 24 * 60 * 60 * 1000) }
    }).sort({ receivedAt: -1 }).limit(10).populate('tenant');

    if (recent.length === 0) return { confidence: 0 };

    const counts = {};
    recent.forEach(p => p.tenant && (counts[p.tenant._id] = (counts[p.tenant._id] || 0) + 1));
    const [topId, count] = Object.entries(counts).sort((a, b) => b[1] - a[1])[0] || [];

    if (count >= 2) {
      const tenant = await Tenant.findById(topId);
      return { tenant, confidence: Math.min(0.9, 0.5 + count * 0.1), basedOnPayments: count };
    }
    return { confidence: 0 };
  }

  async amountBasedMatch(amount, landlordId) {
    const tenants = await Tenant.find({
      landlord: landlordId,
      status: 'active',
      monthlyRent: { $gte: amount * 0.9, $lte: amount * 1.1 }
    }).lean();

    if (tenants.length === 1) return { tenant: tenants[0], confidence: 0.8 };
    if (tenants.length > 1) {
      const recent = await PaymentTransaction.findOne({
        tenant: { $in: tenants.map(t => t._id) },
        status: { $in: ['APPLIED', 'CREDITED'] }
      }).sort({ receivedAt: -1 }).populate('tenant');
      if (recent?.tenant) return { tenant: recent.tenant, confidence: 0.7 };
    }
    return { confidence: 0 };
  }

  // === JARO-WINKLER (House Numbers) ===
  calculateSimilarity(s1, s2) {
    if (!s1 || !s2) return 0;
    if (s1 === s2) return 1.0;
    const norm = s => s.toLowerCase().replace(/[^a-z0-9]/g, '');
    const n1 = norm(s1), n2 = norm(s2);
    if (n1 === n2) return 0.95;

    const jaroWinkler = (a, b) => {
      const len1 = a.length, len2 = b.length;
      if (len1 === 0 || len2 === 0) return 0;
      const dist = Math.floor(Math.max(len1, len2) / 2) - 1;
      const m1 = new Array(len1).fill(false), m2 = new Array(len2).fill(false);
      let matches = 0, trans = 0;

      for (let i = 0; i < len1; i++) {
        const start = Math.max(0, i - dist), end = Math.min(i + dist + 1, len2);
        for (let j = start; j < end; j++) {
          if (m2[j] || a[i] !== b[j]) continue;
          m1[i] = m2[j] = true; matches++; break;
        }
      }
      if (matches === 0) return 0;

      let k = 0;
      for (let i = 0; i < len1; i++) if (m1[i]) {
        while (!m2[k]) k++;
        if (a[i] !== b[k++]) trans++;
      }
      trans /= 2;

      let jaro = (matches/len1 + matches/len2 + (matches - trans)/matches) / 3;
      let prefix = 0;
      for (let i = 0; i < Math.min(4, len1, len2); i++) if (a[i] === b[i]) prefix++; else break;
      return jaro + (prefix * 0.1 * (1 - jaro));
    };

    const sim = jaroWinkler(n1, n2);
    if (n1.length === 2 && n2.length === 2 && n1[0] !== n2[0] && n1[1] === n2[1]) return Math.min(sim, 0.4);
    return sim;
  }
}