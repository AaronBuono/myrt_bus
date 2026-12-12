import { NextRequest, NextResponse } from "next/server";
import { getUser } from "@/lib/auth";
import { getTripPhoto } from "@/lib/queries/trip";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Trip and damage photos are staff-only: served from the database to signed-in staff, never public.
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getUser();
  if (!user) return new NextResponse("Sign in to see this photo.", { status: 401 });
  const { id } = await params;
  if (!UUID.test(id)) return new NextResponse("Not found", { status: 404 });
  const photo = await getTripPhoto(id);
  if (!photo) return new NextResponse("This photo has been deleted.", { status: 404 });
  return new NextResponse(new Uint8Array(photo.data), {
    headers: {
      "Content-Type": photo.contentType,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, max-age=3600",
      "Content-Disposition": "inline",
    },
  });
}
