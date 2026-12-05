import Link from "next/link";
import SignOutButton from "@/components/SignOutButton";

export default function UnauthorizedPage() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-brand-cream px-4">
      <div className="text-center space-y-4 max-w-md">
        <p className="text-2xl font-bold text-brand-blue">No staff access</p>
        <p className="text-base text-[#1A1A1A]">
          Your account doesn&apos;t have access to this page.
        </p>
        <p className="text-base text-[#5E6470]">
          If you were invited, sign in with the email address the invite was sent to and make sure you&apos;ve
          entered the code we emailed you. Otherwise, ask an administrator to send you an invite.
        </p>
        <div className="flex items-center justify-center gap-3 pt-2">
          <Link href="/" className="btn-secondary inline-block">Home</Link>
          <SignOutButton />
        </div>
      </div>
    </div>
  );
}
