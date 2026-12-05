import { createAuthServer } from "@neondatabase/auth/next/server";
import { redirect } from "next/navigation";
import { cache } from "react";
import { sql } from "@/lib/db";
import { BOOKINGS_OPEN } from "@/lib/site";

export type UserRole = "admin" | "lions_staff" | "bus_coordinator" | "waw_staff";

export const ROLE_LABELS: Record<UserRole, string> = {
  admin: "Admin",
  lions_staff: "Lions Staff",
  bus_coordinator: "Bus Coordinator",
  waw_staff: "WAW Staff",
};

export interface AppUser {
  id: string;
  displayName: string;
  email: string;
  role: UserRole;
}

/** Roles that can see licence numbers and home addresses. */
export const PII_ROLES: UserRole[] = ["admin", "lions_staff"];

/** Roles that can record key pickups and returns at the counter. */
export const COUNTER_ROLES: UserRole[] = ["admin", "waw_staff"];

export function canSeePii(user: AppUser): boolean {
  return PII_ROLES.includes(user.role);
}

export function canUseCounter(user: AppUser): boolean {
  return COUNTER_ROLES.includes(user.role);
}

// Lazily initialised so build-time static analysis doesn't fail without env vars.
let _authServer: ReturnType<typeof createAuthServer> | null = null;
function getAuthServer() {
  if (!_authServer) _authServer = createAuthServer();
  return _authServer;
}

/**
 * Whether anyone is signed in, and their staff record if they have one.
 * A signed-in account with no staff record (never invited, or invite expired) has user = null.
 */
// cache(): the layout and page render in parallel and would otherwise both try to claim the invite.
export const getAuthState = cache(async (): Promise<{ signedIn: boolean; user: AppUser | null }> => {
  const { data: session } = await getAuthServer().getSession();
  if (!session?.user?.id) return { signedIn: false, user: null };
  // Unverified emails must not link or claim an invite: anyone can sign up claiming a staff address.
  const user = await getUserByAuthId(session.user.id, session.user.emailVerified ? session.user.email : undefined);
  return { signedIn: true, user };
});

/** Returns the current logged-in staff user, or null. Links or claims an invite on first login (see getUserByAuthId). */
export async function getUser(): Promise<AppUser | null> {
  return (await getAuthState()).user;
}

/** For protected pages: /login if signed out, /unauthorized if signed in without staff access. */
export async function requireUser(): Promise<AppUser> {
  const { signedIn, user } = await getAuthState();
  if (!user) redirect(signedIn ? "/unauthorized" : "/login");
  return user;
}

/** Online booking is open to everyone when BOOKINGS_OPEN=true; while it's closed, a logged-in admin can still book (to test). */
export async function canBook(): Promise<boolean> {
  if (BOOKINGS_OPEN) return true;
  try {
    return (await getUser())?.role === "admin";
  } catch {
    return false;
  }
}

/**
 * Asserts the current user has one of the given roles.
 * Redirects to /login if unauthenticated, or /unauthorized if wrong role.
 */
export async function requireRole(...roles: UserRole[]): Promise<AppUser> {
  const user = await requireUser();
  if (!roles.includes(user.role)) redirect("/unauthorized");
  return user;
}

/**
 * Sends a Neon Auth password-reset email to the given address.
 * Used as the invite mechanism: staff click the link, set their password, and are in.
 * Silently no-ops if Neon Auth email is not configured.
 */
export async function sendNeonAuthPasswordReset(email: string, appUrl: string): Promise<void> {
  try {
    await (getAuthServer() as any).requestPasswordReset({
      email,
      redirectTo: `${appUrl}/reset-password`,
    });
  } catch {
    // Non-fatal — falls back to Resend invite email
  }
}

/**
 * Looks up the app user record by their Neon Auth user ID. If there is none and the email is verified:
 *  1. links an unlinked staff record with that email (staff created before invites existed), else
 *  2. claims an open, unexpired invite for that email: creates the staff record with the invited role
 *     and marks the invite used, in one statement.
 * Only pass an email the auth provider has verified.
 */
export async function getUserByAuthId(authId: string, verifiedEmail?: string): Promise<AppUser | null> {
  const rows = (await sql`
    SELECT id, display_name, email, role
    FROM users
    WHERE neon_auth_user_id = ${authId}
      AND is_active = TRUE
    LIMIT 1
  `) as Array<Record<string, string>>;

  if (rows[0]) {
    const r = rows[0];
    return { id: r.id, displayName: r.display_name, email: r.email, role: r.role as UserRole };
  }

  // Auto-link: if the admin pre-created a staff record with this email but no auth ID yet
  if (verifiedEmail) {
    await sql`
      UPDATE users
      SET neon_auth_user_id = ${authId}
      WHERE neon_auth_user_id IS NULL
        AND LOWER(email) = LOWER(${verifiedEmail})
        AND is_active = TRUE
    `;
    const linked = (await sql`
      SELECT id, display_name, email, role
      FROM users
      WHERE neon_auth_user_id = ${authId}
        AND is_active = TRUE
      LIMIT 1
    `) as Array<Record<string, string>>;
    if (linked[0]) {
      const r = linked[0];
      return { id: r.id, displayName: r.display_name, email: r.email, role: r.role as UserRole };
    }

    const claimed = (await sql`
      WITH inv AS (
        UPDATE staff_invites SET used_at = NOW()
        WHERE LOWER(email) = LOWER(${verifiedEmail})
          AND used_at IS NULL AND revoked_at IS NULL AND expires_at > NOW()
          AND NOT EXISTS (SELECT 1 FROM users WHERE LOWER(email) = LOWER(${verifiedEmail}))
        RETURNING id, display_name, email, role
      ), u AS (
        INSERT INTO users (display_name, email, role, neon_auth_user_id)
        SELECT display_name, email, role, ${authId} FROM inv
        RETURNING id, display_name, email, role
      ), log AS (
        INSERT INTO audit_log (entity_type, entity_id, action, actor_label, details)
        SELECT 'user', u.id::text, 'invite_accepted', u.display_name, jsonb_build_object('invite_id', inv.id, 'role', u.role)
        FROM u, inv
      )
      SELECT id, display_name, email, role FROM u
    `) as Array<Record<string, string>>;
    if (!claimed[0]) {
      // A concurrent request may have just claimed it for this same account.
      const again = (await sql`
        SELECT id, display_name, email, role FROM users WHERE neon_auth_user_id = ${authId} AND is_active = TRUE LIMIT 1
      `) as Array<Record<string, string>>;
      if (!again[0]) return null;
      const r = again[0];
      return { id: r.id, displayName: r.display_name, email: r.email, role: r.role as UserRole };
    }
    const r = claimed[0];
    return { id: r.id, displayName: r.display_name, email: r.email, role: r.role as UserRole };
  }

  return null;
}
