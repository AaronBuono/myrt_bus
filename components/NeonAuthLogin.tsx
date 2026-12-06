"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createAuthClient } from "@neondatabase/auth/next";
import {
  MIN_PASSWORD_LENGTH,
  authCall,
  authErrorMessage,
  isEmailNotVerified,
  passwordProblem,
} from "@/lib/auth-errors";

const authClient = createAuthClient();
const RESEND_COOLDOWN_SECONDS = 30;

type View = "signin" | "signup" | "verify-sent" | "forgot" | "forgot-sent";

/** A valid staff invite the login link pointed at. */
export type Invite = { email: string; name: string; roleLabel: string };

export function NeonAuthLogin({ initialMode, invite }: { initialMode?: "signin" | "signup"; invite?: Invite }) {
  const router = useRouter();
  const [view, setView] = useState<View>(initialMode ?? "signin");

  const [email, setEmail] = useState(invite?.email ?? "");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [displayName, setDisplayName] = useState(invite?.name ?? "");

  const inviteBanner = invite && (
    <div className="rounded-lg bg-[#EEF2FF] border border-brand-blue/20 px-3 py-2.5 text-sm text-brand-blue">
      You&apos;ve been invited as <strong>{invite.roleLabel}</strong>. Use <strong>{invite.email}</strong>; your access is
      set up once that email is verified. Already have an account? Sign in instead.
    </div>
  );
  const [resetEmail, setResetEmail] = useState("");

  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  // Seconds until "Send a new code" can be pressed again.
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const passwordHint = password && password.length < MIN_PASSWORD_LENGTH
    ? `${MIN_PASSWORD_LENGTH - password.length} more character${MIN_PASSWORD_LENGTH - password.length === 1 ? "" : "s"} needed.`
    : null;

  // Neon Auth verifies email with a one-time code. It doesn't send one by itself on sign-up or
  // sign-in (the branch's "verify email on sign-up/sign-in" settings are off), so we always ask.
  // Returns an error message, or null once the code is on its way.
  async function sendCode(): Promise<string | null> {
    const res = await authCall(authClient.emailOtp.sendVerificationOtp({ email, type: "email-verification" }));
    if (res.error) return authErrorMessage(res.error, "send-code");
    setCooldown(RESEND_COOLDOWN_SECONDS);
    return null;
  }

  async function startVerification(): Promise<string | null> {
    const err = await sendCode();
    if (err) return err;
    setCode("");
    setError("");
    setNotice("");
    setView("verify-sent");
    return null;
  }

  async function handleResend() {
    setError("");
    setNotice("");
    setSending(true);
    try {
      const err = await sendCode();
      if (err) setError(`Couldn't send a new code. ${err}`);
      else { setCode(""); setNotice(`New code sent to ${email}. Use the newest email; older codes stop working.`); }
    } finally {
      setSending(false);
    }
  }

  async function handleVerify(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setNotice("");
    setLoading(true);
    try {
      const res = await authCall(authClient.emailOtp.verifyEmail({ email, otp: code.trim() }));
      if (res.error) {
        setError(authErrorMessage(res.error, "verify"));
        return;
      }
      // Auto sign-in after verification is on; if it isn't, signing in with the password now works.
      const session = await authCall(authClient.getSession());
      if (!session.data?.session) {
        const signIn = await authCall(authClient.signIn.email({ email, password }));
        if (signIn.error) { setView("signin"); setError("Email verified. Please sign in."); return; }
      }
      router.push("/dashboard");
    } finally {
      setLoading(false);
    }
  }

  async function handleSignIn(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res = await authCall(authClient.signIn.email({ email, password }));
      if (res.error && isEmailNotVerified(res.error)) {
        // Right password, email not verified yet.
        const err = await startVerification();
        if (err) setError(`Your email isn't verified yet, and we couldn't send a code. ${err}`);
      } else if (res.error) {
        setError(authErrorMessage(res.error, "signin"));
      } else {
        router.push("/dashboard");
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleSignUp(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    const problem = passwordProblem(password);
    if (problem) { setError(problem); return; }
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    setLoading(true);
    try {
      const res = await authCall(authClient.signUp.email({
        email,
        password,
        name: displayName || email,
      }));
      if (res.error) {
        setError(authErrorMessage(res.error, "signup"));
      } else if (!res.data?.token) {
        // Account created; it needs a verified email before it can sign in.
        const err = await startVerification();
        if (err) {
          setView("signin");
          setError(`Account created, but we couldn't send the verification code. Sign in to get a new one. ${err}`);
        }
      } else {
        router.push("/dashboard");
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleForgotPassword(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res = await authCall(authClient.requestPasswordReset({
        email: resetEmail,
        redirectTo: `${window.location.origin}/reset-password`,
      }));
      if (res.error) setError(authErrorMessage(res.error, "forgot"));
      else setView("forgot-sent");
    } finally {
      setLoading(false);
    }
  }

  if (view === "forgot-sent") {
    return (
      <div className="card space-y-4 text-center">
        <div className="w-12 h-12 rounded-full bg-green-100 flex items-center justify-center mx-auto">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#166534" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="20 6 9 17 4 12"/>
          </svg>
        </div>
        <p className="text-sm font-bold text-[#1A1A1A]">Check your email</p>
        <p className="text-sm text-[#5E6470]">
          A password reset link has been sent to <span className="font-semibold text-[#1A1A1A]">{resetEmail}</span>.
        </p>
        <button onClick={() => { setView("signin"); setResetEmail(""); }} className="text-xs text-brand-blue hover:underline">
          Back to sign in
        </button>
      </div>
    );
  }

  if (view === "verify-sent") {
    return (
      <div className="card space-y-4">
        <div>
          <p className="text-base font-bold text-[#1A1A1A]">Check your email</p>
          <p className="text-sm text-[#5E6470] mt-0.5">
            We&apos;ve sent a code to <span className="font-semibold text-[#1A1A1A]">{email}</span>. Enter it here to verify your email.
          </p>
        </div>
        <form onSubmit={handleVerify} className="space-y-4">
          <div>
            <label htmlFor="otp" className="form-label">Code</label>
            <input
              id="otp"
              required
              autoFocus
              inputMode="numeric"
              autoComplete="one-time-code"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              className="form-input text-lg tracking-widest"
            />
          </div>
          {notice && <p role="status" className="text-sm text-green-800 bg-green-50 border border-green-200 rounded-lg px-3 py-2">{notice}</p>}
          {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
          <button type="submit" disabled={loading} className="btn-primary w-full py-2.5">
            {loading ? "Checking…" : "Verify email"}
          </button>
        </form>
        <p className="text-sm text-center text-[#5E6470]">
          No email after a minute? Check your junk folder, or{" "}
          {cooldown > 0 ? (
            <span>send a new code in {cooldown}s</span>
          ) : (
            <button
              type="button"
              onClick={handleResend}
              disabled={sending}
              className="text-brand-blue hover:underline font-semibold disabled:opacity-60"
            >
              {sending ? "sending…" : "send a new code"}
            </button>
          )}
          .
        </p>
      </div>
    );
  }

  if (view === "forgot") {
    return (
      <div className="card space-y-4">
        <div>
          <p className="text-base font-bold text-[#1A1A1A]">Reset your password</p>
          <p className="text-sm text-[#5E6470] mt-0.5">Enter your email and we&apos;ll send you a reset link.</p>
        </div>
        <form onSubmit={handleForgotPassword} className="space-y-4">
          <div>
            <label className="form-label">Email</label>
            <input
              type="email"
              required
              autoFocus
              value={resetEmail}
              onChange={(e) => setResetEmail(e.target.value)}
              className="form-input"
              placeholder="you@example.com"
            />
          </div>
          {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
          <button type="submit" disabled={loading} className="btn-primary w-full py-2.5">
            {loading ? "Sending…" : "Send reset link"}
          </button>
        </form>
        <button onClick={() => { setView("signin"); setError(""); }} className="text-xs text-[#5E6470] hover:underline block text-center w-full">
          Back to sign in
        </button>
      </div>
    );
  }

  if (view === "signup") {
    return (
      <div className="card space-y-4">
        <div>
          <p className="text-base font-bold text-[#1A1A1A]">Create your account</p>
          <p className="text-sm text-[#5E6470] mt-0.5">Use the email address from your invite.</p>
        </div>
        {inviteBanner}
        <form onSubmit={handleSignUp} className="space-y-4">
          <div>
            <label className="form-label">Your name</label>
            <input
              type="text"
              required
              autoFocus
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="form-input"
              placeholder="e.g. Jane Smith"
            />
          </div>
          <div>
            <label className="form-label">Email</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="form-input"
              placeholder="you@example.com"
            />
          </div>
          <div>
            <label className="form-label">Password</label>
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="form-input"
              placeholder="Choose a password"
              aria-describedby="password-hint"
            />
            <p id="password-hint" className={`text-sm mt-1 ${passwordHint ? "text-[#B45309]" : "text-[#5E6470]"}`}>
              {passwordHint ?? `At least ${MIN_PASSWORD_LENGTH} characters.`}
            </p>
          </div>
          <div>
            <label className="form-label">Confirm password</label>
            <input
              type="password"
              required
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="form-input"
              placeholder="Repeat your password"
            />
          </div>
          {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
          <button type="submit" disabled={loading} className="btn-primary w-full py-2.5">
            {loading ? "Creating account…" : "Create account"}
          </button>
        </form>
        <p className="text-xs text-center text-[#5E6470]">
          Already have an account?{" "}
          <button onClick={() => { setView("signin"); setError(""); }} className="text-brand-blue hover:underline font-semibold">
            Sign in
          </button>
        </p>
      </div>
    );
  }

  return (
    <div className="card space-y-4">
      <p className="text-base font-bold text-[#1A1A1A]">Staff sign in</p>
      {inviteBanner}
      <form onSubmit={handleSignIn} className="space-y-4">
        <div>
          <label className="form-label">Email</label>
          <input
            type="email"
            required
            autoFocus
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="form-input"
            placeholder="you@example.com"
          />
        </div>
        <div>
          <div className="flex items-center justify-between mb-1">
            <label className="form-label mb-0">Password</label>
            <button
              type="button"
              onClick={() => { setView("forgot"); setResetEmail(email); setError(""); }}
              className="text-[11px] text-brand-blue hover:underline"
            >
              Forgot password?
            </button>
          </div>
          <input
            type="password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="form-input"
            placeholder="Password"
          />
        </div>
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        <button type="submit" disabled={loading} className="btn-primary w-full py-2.5">
          {loading ? "Signing in…" : "Sign in"}
        </button>
      </form>
      <p className="text-xs text-center text-[#5E6470]">
        First time here?{" "}
        <button onClick={() => { setView("signup"); setError(""); }} className="text-brand-blue hover:underline font-semibold">
          Create account
        </button>
      </p>
    </div>
  );
}
