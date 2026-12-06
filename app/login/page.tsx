import Image from "next/image";
import NeonAuthLoginWrapper from "@/components/NeonAuthLoginWrapper";
import { getUsableInviteByTokenHash } from "@/lib/queries/admin";
import { hashToken, looksLikeToken } from "@/lib/tokens";
import { redirect } from "next/navigation";
import { ROLE_LABELS, getAuthState, type UserRole } from "@/lib/auth";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ mode?: string; invite?: string }>;
}) {
  const { mode, invite: token } = await searchParams;
  const initialMode = mode === "signup" ? "signup" : "signin";

  // Already signed in as staff: go to the portal instead of asking for a password again.
  // An invite link still shows the form (it may be for a different account).
  if (!token) {
    const { user } = await getAuthState().catch(() => ({ user: null }));
    if (user) redirect("/dashboard");
  }

  // The link only identifies the invite and pre-fills the email; access is granted by the verified email on sign-in.
  const row = token && looksLikeToken(token) ? await getUsableInviteByTokenHash(hashToken(token)) : null;
  const invite = row
    ? { email: row.email as string, name: row.display_name as string, roleLabel: ROLE_LABELS[row.role as UserRole] }
    : undefined;

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#F5F6F8] px-4">
      <div className="w-full max-w-sm space-y-5">
        <div className="flex items-center justify-center gap-3">
          <Image src="/logo-lions.png" alt="" width={44} height={44} />
          <div>
            <p className="text-sm font-bold text-brand-blue">Alpine Community Bus</p>
            <p className="text-xs text-[#5E6470]">Staff login</p>
          </div>
        </div>
        {token && !invite && (
          <div role="alert" className="card border-red-300 bg-red-50">
            <p className="text-sm font-semibold text-red-800">
              This invite link has expired or has already been used. Ask an administrator to send you a new one.
            </p>
          </div>
        )}
        <NeonAuthLoginWrapper initialMode={initialMode} invite={invite} />
      </div>
    </div>
  );
}
