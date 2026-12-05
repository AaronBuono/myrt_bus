export const dynamic = "force-dynamic";

import { requireUser } from "@/lib/auth";
import ProtectedHeader from "@/components/ProtectedHeader";

export default async function ProtectedLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await requireUser();

  return (
    <>
      <ProtectedHeader user={user} />
      <main>{children}</main>
    </>
  );
}
