// Turns what people type for a WhatsApp number into E.164 (+2348031234567).
// Nigerian local formats (0803…, 803…) become +234; anything else needs its
// country code (+44…, 0044…). Returns null if it can't be a real number.
export function normalizeWhatsapp(raw: string): string | null {
  const trimmed = raw.trim();
  let digits = trimmed.replace(/\D/g, "");
  if (!digits) return null;
  if (trimmed.startsWith("+")) {
    // already international
  } else if (digits.startsWith("00")) {
    digits = digits.slice(2);
  } else if (digits.startsWith("0") && digits.length === 11) {
    digits = `234${digits.slice(1)}`;
  } else if (/^[789]\d{9}$/.test(digits)) {
    digits = `234${digits}`;
  }
  // "+234 0803…" — country code plus the local leading 0.
  if (digits.startsWith("2340") && digits.length === 14) digits = `234${digits.slice(4)}`;
  if (digits.startsWith("234") && digits.length !== 13) return null;
  if (!/^[1-9]\d{7,14}$/.test(digits)) return null;
  return `+${digits}`;
}

// wa.me links take the number without "+".
export function whatsappLink(e164: string) {
  return `https://wa.me/${e164.replace(/^\+/, "")}`;
}
