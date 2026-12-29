// Plain words for the messages the sign-in service sends back.
const PLAIN = [
  [/invalid login credentials/i, 'That email and password do not match an account. Check both, or use "Forgot your password?" to choose a new one.'],
  [/email not confirmed/i, 'Confirm your email address first. Open the link we emailed you, or send it again below.'],
  [/already (been )?registered/i, 'That email already has an account. Sign in instead, or use "Forgot your password?".'],
  [/should be different from the old/i, 'That is your current password. Choose a different one.'],
  [/password.*(at least|weak|should contain|known|pwned|easy to guess)|weak.?password/i, 'That password is too easy to guess. Use a longer one that you do not use anywhere else.'],
  [/for security purposes|rate limit|too many requests/i, 'That was tried too many times in a short while. Wait a few minutes and try again.'],
  [/failed to fetch|networkerror|network request failed|load failed|fetch failed/i, 'The server could not be reached. Check your connection and try again.'],
  [/banned/i, 'This account has been blocked. Speak to the workshop in-charge.'],
  [/invalid.*email|validate email/i, 'Check the email address. It does not look complete.'],
  [/session.*(missing|not found|expired)|jwt expired|not logged in/i, 'Your sign-in has ended. Ask for a new link and open it on this device.'],
  [/aal2|insufficient_aal/i, 'Enter the code from your authenticator app first, then choose the password.'],
];

export function authText(message) {
  const text = String(message || '');
  return PLAIN.find(([re]) => re.test(text))?.[1] || text || 'Something went wrong. Please try again.';
}
export const isUnconfirmed = (message) => /email not confirmed/i.test(message || '');
/** The service limits how often it emails one address. That it did so would reveal the account exists. */
export const isEmailLimit = (message) => /for security purposes|rate limit|too many requests/i.test(message || '');
