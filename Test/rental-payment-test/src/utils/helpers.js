import { warn } from "./logger.js";

/**
 * Universal phone number normalization
 */
export function normalizePhoneNumber(phone) {
  if (!phone) return null;
  
  try {
    let cleanPhone = phone.replace(/\D/g, '');
    
    if (cleanPhone.startsWith('0')) {
      cleanPhone = '254' + cleanPhone.substring(1);
    } else if (cleanPhone.startsWith('+254')) {
      cleanPhone = cleanPhone.substring(1);
    } else if (cleanPhone.startsWith('254')) {
      // Already in correct format
    } else if (cleanPhone.length === 9) {
      cleanPhone = '254' + cleanPhone;
    } else {
      warn("Unexpected phone number format", { original: phone, cleaned: cleanPhone });
      return null;
    }

    return cleanPhone;
  } catch (error) {
    warn("Phone normalization failed", { phone, error: error.message });
    return null;
  }
}

/**
 * Universal house number extraction
 */
export function extractHouseNumber(text) {
  if (!text) return null;
  
  try {
    const patterns = [
      /(HSE|APT|UNIT|HOUSE|ROOM)[\s\-]*([A-Z0-9\-]+)/i,
      /([A-Z]+\s*\d+\s*[A-Z]*)/i,
      /(?:^|\s)(\d+[A-Z]?)(?:\s|$)/i,
      /REF[\s\:\-]*([A-Z0-9\-]+)/i
    ];

    for (const pattern of patterns) {
      const match = text.match(pattern);
      if (match) {
        return (match[1] || match[0]).trim().replace(/\s+/g, '-').toUpperCase();
      }
    }

    return null;
  } catch (error) {
    warn("House number extraction failed", { text, error: error.message });
    return null;
  }
}

/**
 * Safe number conversion with validation
 */
export function safeNumber(value, defaultValue = 0) {
  try {
    const num = Number(value);
    return isNaN(num) ? defaultValue : num;
  } catch (error) {
    return defaultValue;
  }
}