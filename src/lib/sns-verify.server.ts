import { createVerify } from "node:crypto";

// Amazon SNS message verification. SNS signs every message with a certificate
// it hosts on sns.<region>.amazonaws.com; checking that signature (and the
// topic it came from) is what stops anyone else posting fake reports.
// https://docs.aws.amazon.com/sns/latest/dg/sns-verify-signature-of-message.html

export type SnsMessage = {
  Type: "Notification" | "SubscriptionConfirmation" | "UnsubscribeConfirmation";
  MessageId: string;
  TopicArn: string;
  Message: string;
  Timestamp: string;
  Signature: string;
  SignatureVersion: string;
  SigningCertURL: string;
  Subject?: string;
  SubscribeURL?: string;
  Token?: string;
};

const CERT_URL = /^https:\/\/sns\.[a-z0-9-]+\.amazonaws\.com(\.cn)?\/[^?#]+\.pem$/;
const certCache = new Map<string, string>();

export function isSnsMessage(value: unknown): value is SnsMessage {
  const m = value as Partial<SnsMessage> | null;
  return !!m && typeof m === "object" && typeof m.Type === "string" && typeof m.Signature === "string"
    && typeof m.SigningCertURL === "string" && typeof m.TopicArn === "string" && typeof m.MessageId === "string";
}

// The exact text SNS signed: these fields, in this order, each as "Name\nValue\n".
export function snsStringToSign(m: SnsMessage): string {
  const keys = m.Type === "Notification"
    ? ["Message", "MessageId", ...(m.Subject !== undefined ? ["Subject"] : []), "Timestamp", "TopicArn", "Type"]
    : ["Message", "MessageId", "SubscribeURL", "Timestamp", "Token", "TopicArn", "Type"];
  return keys.map((k) => `${k}\n${(m as Record<string, unknown>)[k] ?? ""}\n`).join("");
}

export function verifySnsSignature(m: SnsMessage, certPem: string): boolean {
  const algorithm = m.SignatureVersion === "2" ? "RSA-SHA256" : m.SignatureVersion === "1" ? "RSA-SHA1" : null;
  if (!algorithm) return false;
  try {
    return createVerify(algorithm).update(snsStringToSign(m), "utf8").verify(certPem, m.Signature, "base64");
  } catch {
    return false;
  }
}

export async function verifySnsMessage(m: SnsMessage, fetchImpl: typeof fetch = fetch): Promise<boolean> {
  if (!CERT_URL.test(m.SigningCertURL)) return false;
  let pem = certCache.get(m.SigningCertURL);
  if (!pem) {
    const res = await fetchImpl(m.SigningCertURL);
    if (!res.ok) return false;
    pem = await res.text();
    certCache.set(m.SigningCertURL, pem);
  }
  return verifySnsSignature(m, pem);
}

// Comma-separated SES_SNS_TOPIC_ARN: the only topics whose reports are accepted.
export function allowedTopic(topicArn: string): boolean {
  const allowed = (process.env.SES_SNS_TOPIC_ARN ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  return allowed.includes(topicArn);
}

export function isAwsSubscribeUrl(url: string | undefined): url is string {
  if (!url) return false;
  try {
    const u = new URL(url);
    return u.protocol === "https:" && /^sns\.[a-z0-9-]+\.amazonaws\.com(\.cn)?$/.test(u.hostname);
  } catch {
    return false;
  }
}
