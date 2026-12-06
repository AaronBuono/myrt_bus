// Plain-English messages for Neon Auth (Better Auth) failures on the staff login page.
//
// The Neon Auth client does NOT return `{ error }` for a 4xx/5xx: its fetch wrapper throws an
// Error carrying the server's message (e.g. "Password too short") and `status`. So every call
// has to be wrapped (see `authCall`) or a rejected password just shows a generic error.

/** Neon Auth's minimum (Better Auth default). The server enforces it; this only warns earlier. */
export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_LENGTH = 128;

export type AuthFailure = { status?: number; message?: string };

export type AuthAction = "signin" | "signup" | "verify" | "send-code" | "forgot" | "reset";

/** Turns whatever an auth call threw (or returned as `error`) into status + message. */
export function toAuthFailure(e: unknown): AuthFailure {
  if (e && typeof e === "object") {
    const o = e as { status?: unknown; message?: unknown };
    return {
      status: typeof o.status === "number" ? o.status : undefined,
      message: typeof o.message === "string" ? o.message : undefined,
    };
  }
  return { message: typeof e === "string" ? e : undefined };
}

/**
 * Runs an auth client call and always resolves to `{ data, error }`, whether the client
 * returned an error or threw one.
 */
export async function authCall<T>(
  p: Promise<{ data?: T | null; error?: unknown }>,
): Promise<{ data: T | null; error: AuthFailure | null }> {
  try {
    const res = await p;
    return { data: res?.data ?? null, error: res?.error ? toAuthFailure(res.error) : null };
  } catch (e) {
    return { data: null, error: toAuthFailure(e) };
  }
}

/** A password problem to show before submitting, or null. */
export function passwordProblem(password: string): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) return `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`;
  if (password.length > MAX_PASSWORD_LENGTH) return `Password must be ${MAX_PASSWORD_LENGTH} characters or fewer.`;
  return null;
}

/** True when sign-in failed only because the email isn't verified yet. */
export function isEmailNotVerified(f: AuthFailure): boolean {
  if (/not verified/i.test(f.message ?? "")) return true;
  return f.status === 403 && !/origin/i.test(f.message ?? "");
}

export function authErrorMessage(f: AuthFailure, action: AuthAction): string {
  const msg = f.message ?? "";

  if (/failed to fetch|network|load failed/i.test(msg) && !f.status)
    return "Couldn't reach the server. Check your internet connection and try again.";
  if (/password too short/i.test(msg)) return `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`;
  if (/password too long/i.test(msg)) return `Password must be ${MAX_PASSWORD_LENGTH} characters or fewer.`;
  if (/already exists/i.test(msg) || (action === "signup" && f.status === 422))
    return "An account with this email already exists. Sign in instead, or use “Forgot password?” if you don't know the password.";
  if (/invalid email or password|invalid password/i.test(msg) || (action === "signin" && f.status === 401))
    return "Incorrect email or password.";
  if (/invalid email/i.test(msg)) return "That email address doesn't look right. Check it and try again.";
  if (/otp expired/i.test(msg)) return "That code has expired. Send a new one.";
  if (/too many attempts/i.test(msg)) return "Too many wrong codes. Send a new one.";
  if (/invalid otp/i.test(msg) || (action === "verify" && f.status === 400))
    return "That code didn't work. Check it, or send a new one.";
  if (/origin/i.test(msg) && f.status === 403)
    return "Sign-in isn't allowed from this web address yet. Use the main site, or ask the administrator to add this address in Neon Auth.";
  if (action === "reset" && /token/i.test(msg)) return "Reset link is invalid or has expired. Please request a new one.";
  if (f.status === 429) return "Too many tries. Wait a minute, then try again.";

  // Unknown: still say what the server said rather than hiding it.
  const detail = msg && !/^HTTP \d+/.test(msg) ? ` (${msg.replace(/\.$/, "")})` : f.status ? ` (error ${f.status})` : "";
  return `Something went wrong${detail}. Please try again.`;
}
