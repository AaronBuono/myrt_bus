export const dynamic = "force-dynamic";

import { requireUser } from "@/lib/auth";
import { redirect } from "next/navigation";

export default async function DashboardPage() {
  const user = await requireUser();

  switch (user.role) {
    case "admin":          redirect("/admin");
    case "waw_staff":      redirect("/coordinator?section=day");
    case "lions_staff":
    case "bus_coordinator": redirect("/coordinator");
    default:               redirect("/unauthorized");
  }
}
