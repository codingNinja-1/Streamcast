// pop_due_email_jobs only picks jobs with fewer attempts than this.
export const MAX_EMAIL_ATTEMPTS = 5;

// A job with an error is still being retried until it runs out of attempts;
// only then has it really failed.
export function emailGaveUp(job: { sent_at: string | null; error: string | null; attempts: number }) {
  return !job.sent_at && !!job.error && job.attempts >= MAX_EMAIL_ATTEMPTS;
}

export function emailRetrying(job: { sent_at: string | null; error: string | null; attempts: number }) {
  return !job.sent_at && !!job.error && job.attempts < MAX_EMAIL_ATTEMPTS;
}
