// Calling codes for the WhatsApp number picker: Nigeria first, then Africa,
// then where the diaspora mostly lives, then the rest alphabetically.
export type Country = { iso: string; name: string; code: string };

export const COUNTRIES: Country[] = [
  { iso: "NG", name: "Nigeria", code: "234" },
  { iso: "GH", name: "Ghana", code: "233" },
  { iso: "KE", name: "Kenya", code: "254" },
  { iso: "ZA", name: "South Africa", code: "27" },
  { iso: "CM", name: "Cameroon", code: "237" },
  { iso: "UG", name: "Uganda", code: "256" },
  { iso: "TZ", name: "Tanzania", code: "255" },
  { iso: "RW", name: "Rwanda", code: "250" },
  { iso: "ZM", name: "Zambia", code: "260" },
  { iso: "ZW", name: "Zimbabwe", code: "263" },
  { iso: "SL", name: "Sierra Leone", code: "232" },
  { iso: "LR", name: "Liberia", code: "231" },
  { iso: "GM", name: "Gambia", code: "220" },
  { iso: "BJ", name: "Benin", code: "229" },
  { iso: "TG", name: "Togo", code: "228" },
  { iso: "CI", name: "Côte d'Ivoire", code: "225" },
  { iso: "SN", name: "Senegal", code: "221" },
  { iso: "ET", name: "Ethiopia", code: "251" },
  { iso: "EG", name: "Egypt", code: "20" },
  { iso: "MW", name: "Malawi", code: "265" },
  { iso: "BW", name: "Botswana", code: "267" },
  { iso: "NA", name: "Namibia", code: "264" },
  { iso: "GB", name: "United Kingdom", code: "44" },
  { iso: "US", name: "United States", code: "1" },
  { iso: "CA", name: "Canada", code: "1" },
  { iso: "IE", name: "Ireland", code: "353" },
  { iso: "AE", name: "United Arab Emirates", code: "971" },
  { iso: "AU", name: "Australia", code: "61" },
  { iso: "DE", name: "Germany", code: "49" },
  { iso: "NL", name: "Netherlands", code: "31" },
  { iso: "FR", name: "France", code: "33" },
  { iso: "IT", name: "Italy", code: "39" },
  { iso: "ES", name: "Spain", code: "34" },
  { iso: "BE", name: "Belgium", code: "32" },
  { iso: "SE", name: "Sweden", code: "46" },
  { iso: "FI", name: "Finland", code: "358" },
  { iso: "NO", name: "Norway", code: "47" },
  { iso: "PL", name: "Poland", code: "48" },
  { iso: "CY", name: "Cyprus", code: "357" },
  { iso: "QA", name: "Qatar", code: "974" },
  { iso: "SA", name: "Saudi Arabia", code: "966" },
  { iso: "IN", name: "India", code: "91" },
  { iso: "CN", name: "China", code: "86" },
  { iso: "MY", name: "Malaysia", code: "60" },
  { iso: "BR", name: "Brazil", code: "55" },
  { iso: "JM", name: "Jamaica", code: "1" },
  { iso: "TT", name: "Trinidad and Tobago", code: "1" },
];

// 🇳🇬 from "NG".
export function flag(iso: string) {
  return String.fromCodePoint(...[...iso.toUpperCase()].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));
}

// The full international number from the picked country and what was typed.
// A number typed with its own "+" (or 00) wins; a local leading 0 is dropped
// (0803… with Nigeria → +234803…).
export function withCountryCode(code: string, typed: string): string | null {
  const t = typed.trim();
  if (!t) return null;
  if (t.startsWith("+")) return `+${t.replace(/\D/g, "")}`;
  let digits = t.replace(/\D/g, "");
  if (!digits) return null;
  if (digits.startsWith("00")) return `+${digits.slice(2)}`;
  if (digits.startsWith(code) && digits.length > code.length + 8) return `+${digits}`;
  digits = digits.replace(/^0+/, "");
  return `+${code}${digits}`;
}
