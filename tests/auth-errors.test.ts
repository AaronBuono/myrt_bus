// Staff login error handling: Neon Auth failures must reach the user as plain messages.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  authCall,
  authErrorMessage,
  isEmailNotVerified,
  passwordProblem,
} from "@/lib/auth-errors";

test("passwordProblem enforces Neon Auth's 8-character minimum", () => {
  assert.equal(passwordProblem("balls"), "Password must be at least 8 characters.");
  assert.equal(passwordProblem("1234567"), "Password must be at least 8 characters.");
  assert.equal(passwordProblem("12345678"), null);
  assert.match(passwordProblem("x".repeat(129)) ?? "", /128/);
});

test("authErrorMessage maps Better Auth messages to plain English", () => {
  const m = (message: string, status: number, action: Parameters<typeof authErrorMessage>[1]) =>
    authErrorMessage({ message, status }, action);
  assert.equal(m("Password too short", 400, "signup"), "Password must be at least 8 characters.");
  assert.match(m("User already exists. Use another email.", 422, "signup"), /already exists. Sign in instead/);
  assert.equal(m("Invalid email or password", 401, "signin"), "Incorrect email or password.");
  assert.match(m("Invalid email", 400, "signup"), /email address doesn't look right/);
  assert.match(m("Invalid OTP", 400, "verify"), /code didn't work/);
  assert.match(m("OTP expired", 400, "verify"), /expired. Send a new one/);
  assert.match(m("Too many attempts", 403, "verify"), /Too many wrong codes/);
  assert.match(m("Invalid origin", 403, "signin"), /web address/);
  assert.match(m("Invalid token", 400, "reset"), /Reset link is invalid/);
  assert.match(m("", 429, "send-code"), /Wait a minute/);
  // Unknown errors still show what the server said.
  assert.equal(m("Something odd.", 500, "signup"), "Something went wrong (Something odd). Please try again.");
  assert.equal(m("HTTP 502 Bad Gateway", 502, "signup"), "Something went wrong (error 502). Please try again.");
  assert.match(authErrorMessage({ message: "Failed to fetch" }, "signin"), /internet connection/);
});

test("isEmailNotVerified spots an unverified sign-in but not a blocked origin", () => {
  assert.equal(isEmailNotVerified({ status: 403, message: "Email not verified" }), true);
  assert.equal(isEmailNotVerified({ status: 403, message: "Invalid origin" }), false);
  assert.equal(isEmailNotVerified({ status: 401, message: "Invalid email or password" }), false);
});

test("the real Neon Auth client throws on a rejected password; authCall turns it into an error", async () => {
  const g = globalThis as Record<string, unknown>;
  const saved = { window: g.window, fetch: g.fetch };
  g.window = {
    location: { origin: "http://localhost:3000", href: "http://localhost:3000/login" },
    addEventListener() {},
    removeEventListener() {},
  };
  g.fetch = async () =>
    new Response(JSON.stringify({ code: "PASSWORD_TOO_SHORT", message: "Password too short" }), {
      status: 400,
      headers: { "content-type": "application/json" },
    });
  try {
    const { createAuthClient } = await import("@neondatabase/auth/next");
    const client = createAuthClient();
    // This is why the old form showed "Something went wrong": the call rejects instead of returning { error }.
    await assert.rejects(client.signUp.email({ email: "a@example.com", password: "balls", name: "A" }), /Password too short/);
    const res = await authCall(client.signUp.email({ email: "a@example.com", password: "balls", name: "A" }));
    assert.deepEqual(res.error, { status: 400, message: "Password too short" });
    assert.equal(authErrorMessage(res.error!, "signup"), "Password must be at least 8 characters.");
  } finally {
    g.window = saved.window;
    g.fetch = saved.fetch;
  }
});
