// Browsers' type="email" accepts "name@gmail", which the mail server rejects
// later ("need fully-qualified address"). Require a dot in the domain too.
export function isCompleteEmail(email: string) {
  return /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)*\.[A-Za-z]{2,}$/.test(email.trim());
}

export const INCOMPLETE_EMAIL_MESSAGE = "That email address looks incomplete. Check the ending, like name@gmail.com.";
