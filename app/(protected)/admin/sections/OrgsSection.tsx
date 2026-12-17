import { getOrganisations } from "@/lib/queries/admin";
import OrgForm from "@/components/admin/OrgForm";
import DeleteOrgBtn from "@/components/admin/DeleteOrgBtn";
import Link from "next/link";

function fmtDate(d: unknown) {
  if (!d) return "-";
  return new Date(d as string).toLocaleDateString("en-AU", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

type Props = {
  editId?: string;
  create?: boolean;
};

export default async function OrgsSection({ editId, create }: Props) {
  const orgs = await getOrganisations();
  const editing = editId ? orgs.find((o) => o.id === editId) : null;
  const showForm = create || !!editing;

  return (
    <div className="space-y-6">
      {/* Form (create or edit) */}
      {showForm && (
        <div className="card">
          <h2 className="text-base font-bold text-brand-blue mb-4">
            {editing ? `Edit: ${editing.name as string}` : "Add Organisation"}
          </h2>
          <OrgForm editing={editing ? { ...editing, created_at: undefined } : null} />
        </div>
      )}

      {/* Table */}
      <div className="card p-0 overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#DDE1EA]">
          <h2 className="text-base font-bold text-brand-blue">
            Organisations <span className="text-[#5E6470] font-normal text-sm">({orgs.length})</span>
          </h2>
          {!showForm && (
            <Link href="/admin?section=orgs&create=1" className="btn-primary text-xs px-3 py-2">
              + Add Organisation
            </Link>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-[#F8F9FC] border-b border-[#DDE1EA]">
                <th className="text-left px-4 py-3 text-xs font-bold text-[#5E6470] uppercase tracking-wide">Name</th>
                <th className="text-left px-4 py-3 text-xs font-bold text-[#5E6470] uppercase tracking-wide">Cat</th>
                <th className="text-left px-4 py-3 text-xs font-bold text-[#5E6470] uppercase tracking-wide">Code</th>
                <th className="text-left px-4 py-3 text-xs font-bold text-[#5E6470] uppercase tracking-wide hidden md:table-cell">Contact</th>
                <th className="text-left px-4 py-3 text-xs font-bold text-[#5E6470] uppercase tracking-wide hidden lg:table-cell">Insurance</th>
                <th className="text-left px-4 py-3 text-xs font-bold text-[#5E6470] uppercase tracking-wide hidden lg:table-cell">Expiry</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F0F1F4]">
              {orgs.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-[#5E6470]">
                    No organisations yet.
                  </td>
                </tr>
              )}
              {orgs.map((org) => (
                <tr key={org.id as string} className={`hover:bg-[#F8F9FC] transition-colors ${org.id === editId ? "bg-[#EEF2FF]" : ""}`}>
                  <td className="px-4 py-3">
                    <p className="font-semibold">{org.name as string}</p>
                    {!!org.notes && (
                      <p className="text-xs text-[#5E6470] mt-0.5">{(org.notes as string).slice(0, 60)}{(org.notes as string).length > 60 ? "…" : ""}</p>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <span className={(org.category as string) === "c" ? "badge-green" : "badge-blue"}>
                      Cat {(org.category as string).toUpperCase()}
                    </span>
                  </td>
                  <td className="px-4 py-3 font-mono text-xs">
                    {(org.customer_code as string | null) ?? (
                      (org.category as string) === "b" ? "-" : <span className="badge-red">Needs a code</span>
                    )}
                  </td>
                  <td className="px-4 py-3 hidden md:table-cell">
                    <p className="text-xs font-medium">{org.authorised_contact as string}</p>
                    <p className="text-xs text-[#5E6470]">{org.contact_phone as string}</p>
                  </td>
                  <td className="px-4 py-3 hidden lg:table-cell">
                    {org.has_public_liability ? (
                      <span className="badge-green">Yes</span>
                    ) : (
                      <span className="badge-red">No</span>
                    )}
                  </td>
                  <td className="px-4 py-3 hidden lg:table-cell text-[#5E6470] text-xs">
                    {fmtDate(org.policy_expiry_date)}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2 justify-end">
                      <Link
                        href={`/admin?section=orgs&editId=${org.id as string}`}
                        className="text-xs text-brand-blue hover:underline font-semibold"
                      >
                        Edit
                      </Link>
                      <DeleteOrgBtn orgId={org.id as string} orgName={org.name as string} />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
