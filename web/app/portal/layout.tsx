import type { Metadata } from "next";

export const metadata: Metadata = { title: "Otomater Customer Portal", description: "Project status and support" };

export default function PortalLayout({ children }: { children: React.ReactNode }) {
  return <div className="min-h-screen bg-soft">{children}</div>;
}
