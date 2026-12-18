export const dynamic = "force-dynamic";

import type { Metadata } from "next";
import { getCurrentConditions } from "@/lib/queries/booking";
import { OPERATOR_NAME } from "@/lib/site";
import LegalPage from "@/components/LegalPage";

export const metadata: Metadata = { title: "Conditions of use" };

export default async function ConditionsPage() {
  const conditions = await getCurrentConditions();

  return (
    <LegalPage
      title="Conditions of use"
      intro={<p>Every hirer of the Alpine Community Bus agrees to these conditions, set by the {OPERATOR_NAME}, when they book.</p>}
    >
      <p className="legal-text" style={{ marginTop: 24 }}>
        {conditions?.content ?? "The conditions of use are shown when you make a booking."}
      </p>
    </LegalPage>
  );
}
