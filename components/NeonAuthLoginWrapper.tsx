"use client";

import dynamic from "next/dynamic";
import type { Invite } from "./NeonAuthLogin";

const NeonAuthLogin = dynamic(
  () => import("./NeonAuthLogin").then((m) => m.NeonAuthLogin),
  { ssr: false, loading: () => <div className="h-32 animate-pulse bg-[#F0F1F4] rounded-xl" /> }
);

export default function NeonAuthLoginWrapper(props: { initialMode?: "signin" | "signup"; invite?: Invite }) {
  return <NeonAuthLogin {...props} />;
}
