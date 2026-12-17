const STATUS_MAP: Record<string, { cls: string; label: string }> = {
  confirmed: { cls: "badge-blue",  label: "Confirmed" },
  picked_up: { cls: "badge-amber", label: "Picked up" },
  returned:  { cls: "badge-green", label: "Dropped off" },
  cancelled: { cls: "badge-red",   label: "Cancelled" },
};

const SOURCE_MAP: Record<string, { cls: string; label: string }> = {
  online: { cls: "badge-blue",  label: "Online" },
  waw:    { cls: "badge-amber", label: "WAW" },
  paper:  { cls: "badge-slate", label: "Paper" },
  admin:  { cls: "badge-purple", label: "Admin" },
};

/**
 * Who made the booking: the hirer online, WAW staff on their behalf, or an admin
 * (copied from paper, or taken directly). `by` adds the staff member's name, e.g. "Admin · AJ".
 */
export function SourceBadge({ source, by }: { source: string; by?: string | null }) {
  const { cls, label } = SOURCE_MAP[source] ?? { cls: "badge-blue", label: source };
  return <span className={cls}>{by && source !== "online" ? `${label} · ${by}` : label}</span>;
}

export default function StatusBadge({ status }: { status: string }) {
  const { cls, label } = STATUS_MAP[status] ?? { cls: "badge-blue", label: status };
  return <span className={cls}>{label}</span>;
}
