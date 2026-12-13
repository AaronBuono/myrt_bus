export const dynamic = "force-dynamic";

import type { Metadata } from "next";
import { getCurrentConditions } from "@/lib/queries/booking";
import { getHelpEmail } from "@/lib/queries/home";
import { OPERATOR_NAME } from "@/lib/site";
import LegalPage from "@/components/LegalPage";

export const metadata: Metadata = { title: "Conditions of use" };

export default async function ConditionsPage() {
  const [conditions, email] = await Promise.all([getCurrentConditions(), getHelpEmail()]);

  return (
    <LegalPage
      title="Conditions of use"
      helpEmail={email}
      intro={<p>Every hirer of the Alpine Community Bus agrees to these conditions, set by the {OPERATOR_NAME}, when they book.</p>}
    >
      <div style={{ marginTop: 24 }}>
        {conditions
          ? conditions.content.split(/\n+/).filter((l) => l.trim()).map((line, i) => (
              <p key={i} style={{ marginTop: i ? 12 : 0 }}>{line}</p>
            ))
          : <p>The conditions of use are shown when you make a booking.</p>}
      </div>
    </LegalPage>
  );
}
