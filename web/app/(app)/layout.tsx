import { redirect } from "next/navigation";
import { Shell } from "@/components/shell";
import { getSid } from "@/lib/session";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  if (!(await getSid())) redirect("/login");
  return <Shell>{children}</Shell>;
}
