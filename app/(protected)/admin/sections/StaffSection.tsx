import { getStaffUsers, getOpenStaffInvites } from "@/lib/queries/admin";
import {
  toggleUserActiveAction, updateStaffUserAction, inviteStaffAction, resendStaffInviteAction, revokeStaffInviteAction,
} from "@/app/actions/admin";
import { ROLE_LABELS } from "@/lib/auth";
import Link from "next/link";
import DeleteStaffBtn from "@/components/admin/DeleteStaffBtn";

const INVITE_NOTICES: Record<string, { text: string; error?: boolean }> = {
  sent: { text: "Invite sent. It expires in 48 hours." },
  email_failed: { text: "The invite was created but the email failed to send. Use Resend below, or check the email settings.", error: true },
  exists: { text: "There's already a staff member with that email. Edit or reactivate them instead.", error: true },
  invalid: { text: "Enter a name, a valid email address and a role.", error: true },
  deleted: { text: "Staff member deleted." },
  in_use: { text: "They can't be deleted because bookings or the audit history refer to them. Deactivate them instead.", error: true },
  self: { text: "You can't delete your own account.", error: true },
};

function fmtDateTime(d: unknown) {
  return new Date(d as string).toLocaleString("en-AU", {
    day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Australia/Melbourne",
  });
}

function fmtDate(d: unknown) {
  if (!d) return "Never";
  return new Date(d as string).toLocaleDateString("en-AU", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

type Props = {
  editId?: string;
  create?: boolean;
  invite?: string;
};

export default async function StaffSection({ editId, create, invite }: Props) {
  const [users, invites] = await Promise.all([getStaffUsers(), getOpenStaffInvites()]);
  const notice = invite ? INVITE_NOTICES[invite] : undefined;
  const editing = editId ? users.find((u) => u.id === editId) : null;
  const showForm = create || !!editing;

  return (
    <div className="space-y-6">
      {notice && (
        <div role="status" className={`card max-w-xl ${notice.error ? "border-red-300 bg-red-50 text-red-800" : "border-green-300 bg-green-50 text-green-900"}`}>
          <p className="text-sm font-semibold">{notice.text}</p>
        </div>
      )}

      {/* Form */}
      {showForm && (
        <div className="card max-w-xl">
          <h2 className="text-base font-bold text-brand-blue mb-4">
            {editing ? `Edit: ${editing.display_name as string}` : "Invite a staff member"}
          </h2>
          <form action={editing ? updateStaffUserAction : inviteStaffAction} className="space-y-4">
            {editing && <input type="hidden" name="userId" value={editing.id as string} />}

            <div>
              <label className="form-label">Display Name *</label>
              <input
                name="display_name"
                required
                defaultValue={editing?.display_name as string}
                className="form-input"
                placeholder="e.g. Jane Smith"
              />
            </div>

            <div>
              <label className="form-label">Email *</label>
              <input
                type="email"
                name="email"
                required
                defaultValue={editing?.email as string}
                className="form-input"
              />
            </div>

            <div>
              <label className="form-label">Role *</label>
              <select name="role" required defaultValue={editing?.role as string ?? "bus_coordinator"} className="form-input">
                <option value="admin">Admin</option>
                <option value="lions_staff">Lions Staff</option>
                <option value="bus_coordinator">Bus Coordinator</option>
                <option value="waw_staff">WAW Staff</option>
              </select>
            </div>

            {!editing && (
              <p className="text-sm text-[#5E6470]">
                We&apos;ll email them a link to create their account with this email address. Their access is set up
                automatically once they verify it. The link expires in 48 hours.
              </p>
            )}

            <div className="flex gap-3 pt-2">
              <button type="submit" className="btn-primary">
                {editing ? "Save Changes" : "Send invite"}
              </button>
              <Link href="/admin?section=staff" className="btn-secondary">Cancel</Link>
            </div>
          </form>
        </div>
      )}

      {/* Table */}
      <div className="card p-0 overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#DDE1EA]">
          <h2 className="text-base font-bold text-brand-blue">
            Staff Members <span className="text-[#5E6470] font-normal text-sm">({users.length})</span>
          </h2>
          {!showForm && (
            <Link href="/admin?section=staff&create=1" className="btn-primary text-xs px-3 py-2">
              + Invite staff
            </Link>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-[#F8F9FC] border-b border-[#DDE1EA]">
                <th className="text-left px-4 py-3 text-xs font-bold text-[#5E6470] uppercase tracking-wide">Name</th>
                <th className="text-left px-4 py-3 text-xs font-bold text-[#5E6470] uppercase tracking-wide">Role</th>
                <th className="text-left px-4 py-3 text-xs font-bold text-[#5E6470] uppercase tracking-wide hidden md:table-cell">Last Login</th>
                <th className="text-left px-4 py-3 text-xs font-bold text-[#5E6470] uppercase tracking-wide">Status</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F0F1F4]">
              {users.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-[#5E6470]">
                    No staff members yet.
                  </td>
                </tr>
              )}
              {users.map((u) => (
                <tr key={u.id as string} className={`hover:bg-[#F8F9FC] transition-colors ${u.id === editId ? "bg-[#EEF2FF]" : ""}`}>
                  <td className="px-4 py-3">
                    <p className="font-semibold">{u.display_name as string}</p>
                    <p className="text-xs text-[#5E6470]">{u.email as string}</p>
                    {!u.neon_auth_user_id && (
                      <p className="text-xs text-amber-600 mt-0.5">Hasn&apos;t signed in yet</p>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <span className={
                      u.role === "admin" ? "badge-blue" :
                      u.role === "bus_coordinator" ? "badge-amber" : "badge-green"
                    }>
                      {ROLE_LABELS[u.role as keyof typeof ROLE_LABELS] ?? u.role as string}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-[#5E6470] hidden md:table-cell">
                    {fmtDate(u.last_login_at)}
                  </td>
                  <td className="px-4 py-3">
                    {u.is_active ? (
                      <span className="badge-green">Active</span>
                    ) : (
                      <span className="badge-red">Inactive</span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2 justify-end">
                      <Link
                        href={`/admin?section=staff&editId=${u.id as string}`}
                        className="text-xs text-brand-blue hover:underline font-semibold"
                      >
                        Edit
                      </Link>
                      <form action={toggleUserActiveAction}>
                        <input type="hidden" name="userId" value={u.id as string} />
                        <input type="hidden" name="isActive" value={u.is_active ? "false" : "true"} />
                        <button
                          type="submit"
                          className={`text-xs font-semibold ${
                            u.is_active
                              ? "text-red-500 hover:text-red-700"
                              : "text-green-600 hover:text-green-800"
                          }`}
                        >
                          {u.is_active ? "Deactivate" : "Activate"}
                        </button>
                      </form>
                      <DeleteStaffBtn userId={u.id as string} name={u.display_name as string} />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Pending invites */}
      {invites.length > 0 && (
        <div className="card p-0 overflow-hidden">
          <div className="px-5 py-4 border-b border-[#DDE1EA]">
            <h2 className="text-base font-bold text-brand-blue">
              Pending invites <span className="text-[#5E6470] font-normal text-sm">({invites.length})</span>
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <tbody className="divide-y divide-[#F0F1F4]">
                {invites.map((i) => (
                  <tr key={i.id as string}>
                    <td className="px-4 py-3">
                      <p className="font-semibold">{i.display_name as string}</p>
                      <p className="text-xs text-[#5E6470]">{i.email as string}</p>
                    </td>
                    <td className="px-4 py-3">{ROLE_LABELS[i.role as keyof typeof ROLE_LABELS]}</td>
                    <td className="px-4 py-3 text-[#5E6470]">
                      {i.expired
                        ? <span className="badge-red">Expired</span>
                        : <>Expires {fmtDateTime(i.expires_at)}</>}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3 justify-end">
                        <form action={resendStaffInviteAction}>
                          <input type="hidden" name="inviteId" value={i.id as string} />
                          <button type="submit" className="text-xs font-semibold text-brand-blue hover:underline">Resend</button>
                        </form>
                        <form action={revokeStaffInviteAction}>
                          <input type="hidden" name="inviteId" value={i.id as string} />
                          <button type="submit" className="text-xs font-semibold text-red-500 hover:text-red-700">Revoke</button>
                        </form>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="card bg-[#EEF2FF] border-brand-blue/20">
        <h3 className="text-sm font-bold text-brand-blue mb-2">How staff login works</h3>
        <p className="text-sm text-[#5E6470]">
          Invite someone with their email address and role. They get an email with a link to create their account using that
          address. Once they verify the email, their staff access and role are set up automatically. Invites expire after 48 hours;
          resend one to give them another 48 hours.
        </p>
        <p className="text-sm text-[#5E6470] mt-2">
          Someone who creates an account without an invite gets no staff access. To change a role later, use Edit.
          To remove access, use Deactivate. Delete only works for staff with no history (for example a test account
          or someone who never used the portal), and it doesn&apos;t delete their login in Neon Auth.
        </p>
      </div>
    </div>
  );
}
