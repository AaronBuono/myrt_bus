import { getSystemSettings, getActiveBankWithHours } from "@/lib/queries/admin";
import { updateSystemSettingsAction, updateBankAction, updateOpeningHourAction } from "@/app/actions/admin";

// day_of_week: 0 = Monday … 6 = Sunday (see db/schema.sql)
const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

export type SettingsPart = "general" | "hours" | "bank";

// One sub-tab of Settings at a time (General, Opening hours, Bank), so admins
// don't scroll past the other forms to find one.
export default async function SettingsSection({ part = "general" }: { part?: SettingsPart }) {
  const [settings, bankData] = await Promise.all([
    getSystemSettings(),
    getActiveBankWithHours(),
  ]);

  const bank = bankData?.bank;
  // Always show all 7 days; a day with no saved row is created on first save.
  const saved = bankData?.hours ?? [];
  const hours = DAYS.map((_, d) =>
    saved.find((h) => Number(h.day_of_week) === d) ??
      { day_of_week: d, is_open: false, opening_time: "09:00", closing_time: "17:00", not_set: true },
  );

  return (
    <div className="space-y-6 max-w-2xl">
      {/* System Settings */}
      {part === "general" && (
      <div className="card">
        <h2 className="text-base font-bold text-brand-blue mb-4">Organisation Settings</h2>
        <form action={updateSystemSettingsAction} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="form-label">Registered Name</label>
            <input
              name="registered_name"
              defaultValue={settings?.registered_name as string}
              className="form-input"
            />
          </div>
          <div>
            <label className="form-label">Registration Number</label>
            <input
              name="registration_number"
              defaultValue={settings?.registration_number as string}
              className="form-input"
            />
          </div>
          <div>
            <label className="form-label">ABN</label>
            <input
              name="abn"
              defaultValue={settings?.abn as string}
              className="form-input"
            />
          </div>
          <div>
            <label className="form-label">Treasurer Name</label>
            <input
              name="treasurer_name"
              defaultValue={settings?.treasurer_name as string}
              className="form-input"
            />
          </div>
          <div>
            <label className="form-label">Treasurer Mobile</label>
            <input
              name="treasurer_mobile"
              defaultValue={settings?.treasurer_mobile as string}
              className="form-input"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="form-label">Postal Address</label>
            <textarea
              name="postal_address"
              rows={2}
              defaultValue={settings?.postal_address as string}
              className="form-input resize-y"
            />
          </div>
          <div>
            <label className="form-label">Hirer contact &amp; reply email</label>
            <input
              type="email"
              name="email_reply_to"
              defaultValue={settings?.email_reply_to as string}
              placeholder="name@example.com"
              className="form-input"
            />
            <p className="text-xs text-[#5E6470] mt-1">Emails are sent from bookings@, which has no inbox. When someone presses Reply, it goes here. Also shown on the website as the contact email.</p>
          </div>
          <div>
            <label className="form-label">Bus can be picked up and dropped off between</label>
            <div className="flex items-center gap-2">
              <input type="time" step={900} name="return_earliest" aria-label="Earliest pick-up or drop-off time"
                defaultValue={String(settings?.return_earliest ?? "06:00").slice(0, 5)} className="form-input" />
              <span>and</span>
              <input type="time" step={900} name="return_latest" aria-label="Latest pick-up or drop-off time"
                defaultValue={String(settings?.return_latest ?? "23:00").slice(0, 5)} className="form-input" />
            </div>
            <p className="text-xs text-[#5E6470] mt-1">Any day. If WAW is closed at the pick-up time, the hirer gets the key at WAW's last opening before it (Settings → Opening hours). Keys go back through the key slot.</p>
          </div>
          <div>
            <label className="form-label">Online cancel cutoff (hours before pickup)</label>
            <input
              type="number"
              min={0}
              step={1}
              name="self_cancel_cutoff_hours"
              defaultValue={String(settings?.self_cancel_cutoff_hours ?? 0)}
              className="form-input"
            />
            <p className="text-xs text-[#5E6470] mt-1">0 = customers can change or cancel online any time before pickup.</p>
          </div>
          <div>
            <label className="form-label">Booking notices to</label>
            <input
              name="admin_notify_email"
              defaultValue={(settings?.admin_notify_email as string) ?? ""}
              placeholder="All active admins"
              className="form-input"
            />
            <p className="text-xs text-[#5E6470] mt-1">New bookings, date changes, cancellations and confirmations that bounce. Comma-separated. Leave blank to email every active admin.</p>
          </div>
          <div className="sm:col-span-2">
            <button type="submit" className="btn-primary">Save Settings</button>
          </div>
        </form>
      </div>
      )}

      {/* Bank Details */}
      {part === "bank" && (bank ? (
        <div className="card">
          <h2 className="text-base font-bold text-brand-blue mb-4">Bank Details</h2>
          <form action={updateBankAction} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <input type="hidden" name="bankId" value={bank.id as string} />
            <div className="sm:col-span-2">
              <label className="form-label">Bank Name</label>
              <input
                name="bank_name"
                defaultValue={bank.bank_name as string}
                className="form-input"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="form-label">Street Address</label>
              <input
                name="street_address"
                defaultValue={bank.street_address as string}
                className="form-input"
              />
            </div>
            <div>
              <label className="form-label">Phone</label>
              <input
                name="phone"
                defaultValue={bank.phone as string}
                className="form-input"
              />
            </div>
            <div>
              <label className="form-label">BSB</label>
              <input
                name="bsb"
                defaultValue={bank.bsb as string}
                className="form-input font-mono"
              />
            </div>
            <div>
              <label className="form-label">Account Number</label>
              <input
                name="account_number"
                defaultValue={bank.account_number as string}
                className="form-input font-mono"
              />
            </div>
            <div className="sm:col-span-2">
              <button type="submit" className="btn-primary">Save Bank Details</button>
            </div>
          </form>
        </div>
      ) : (
        <div className="card">
          <p className="text-[#5E6470]">No active bank record found.</p>
        </div>
      ))}

      {/* Opening Hours */}
      {part === "hours" && !bank && (
        <div className="card">
          <p className="text-[#5E6470]">Add bank details first. Opening hours belong to the bank record (the WAW office).</p>
        </div>
      )}
      {part === "hours" && bank && (
        <div className="card">
          <h2 className="text-base font-bold text-brand-blue mb-1">Opening hours (pick-up times)</h2>
          <p className="text-xs text-[#5E6470] mb-3">Hirers can only pick up on open days, between these times. Save each day you change.</p>
          <div className="divide-y divide-[#F0F1F4]">
            {hours.map((h) => (
              <form
                key={h.day_of_week as number}
                action={updateOpeningHourAction}
                className="flex items-center gap-3 py-3"
              >
                <input type="hidden" name="bankId" value={bank.id as string} />
                <input type="hidden" name="day_of_week" value={h.day_of_week as number} />
                <span className="w-24 text-sm font-medium">{DAYS[h.day_of_week as number]}</span>
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    name="is_open"
                    value="true"
                    defaultChecked={h.is_open as boolean}
                    className="form-checkbox"
                  />
                  Open
                </label>
                <input
                  type="time"
                  name="opening_time"
                  defaultValue={String(h.opening_time ?? "09:00").slice(0, 5)}
                  className="form-input w-32 text-sm"
                />
                <span className="text-[#5E6470] text-sm">to</span>
                <input
                  type="time"
                  name="closing_time"
                  defaultValue={String(h.closing_time ?? "17:00").slice(0, 5)}
                  className="form-input w-32 text-sm"
                />
                <button type="submit" className="btn-secondary text-xs px-2.5 py-1.5">
                  Save
                </button>
                {"not_set" in h && <span className="text-xs text-[#B45309]">Not saved yet</span>}
              </form>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
