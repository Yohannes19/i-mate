import { api, ApiError, clearSession, getSession, saveSession } from "./api";

/** Accounts. Sign in or create one, and this device is registered with the server.
 * Nothing here is needed for the app itself: only for reminders that reach you while the
 * app is closed, and for the cloud AI. */

export const MIN_PASSWORD_LENGTH = 10;

export type AccountResult = { ok: true } | { ok: false; message: string; status: number };

const failure = (error: unknown): AccountResult =>
  error instanceof ApiError
    ? { ok: false, message: error.message, status: error.status }
    : { ok: false, message: "Something went wrong. Try again.", status: 0 };

/** Check what was typed BEFORE asking the server: clearer messages, fewer wasted tries. */
export function checkCredentials(email: string, password: string): string | null {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return "Enter a valid email address.";
  if (password.length < MIN_PASSWORD_LENGTH) return `Use a password of at least ${MIN_PASSWORD_LENGTH} characters.`;
  return null;
}

/** With a token in hand, register this device and remember both. */
async function establish(token: string, email: string): Promise<AccountResult> {
  try {
    const { deviceId } = await api.createDevice(token);
    await saveSession(token, deviceId, email);
    return { ok: true };
  } catch (error) {
    return failure(error);
  }
}

export async function signUp(email: string, password: string, inviteCode: string): Promise<AccountResult> {
  const clean = email.trim().toLowerCase();
  const problem = checkCredentials(clean, password);
  if (problem) return { ok: false, message: problem, status: 0 };
  if (!inviteCode.trim()) return { ok: false, message: "Enter the invite code.", status: 0 };
  try {
    return await establish(await api.signUp(clean, password, inviteCode), clean);
  } catch (error) {
    return failure(error);
  }
}

export async function signIn(email: string, password: string): Promise<AccountResult> {
  const clean = email.trim().toLowerCase();
  if (!clean || !password) return { ok: false, message: "Enter your email and password.", status: 0 };
  try {
    return await establish(await api.signIn(clean, password), clean);
  } catch (error) {
    return failure(error);
  }
}

/** Sign out of this device: stop notifications here, tell the server (best effort), and
 * forget the token. Reminders and everything else stay on the phone. */
export async function signOut(): Promise<void> {
  const session = await getSession();
  try {
    const registration = await navigator.serviceWorker?.ready;
    await (await registration?.pushManager.getSubscription())?.unsubscribe();
  } catch {
    // No push here, or no service worker: nothing to stop.
  }
  if (session) {
    await api.deleteDevice(session).catch(() => {}); // the server forgets this phone and its copies of reminders
    await api.signOut(session.token).catch(() => {});
  }
  await clearSession(); // always, even if the server could not be reached
}
