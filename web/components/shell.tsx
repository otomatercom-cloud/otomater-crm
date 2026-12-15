"use client";
import { BarChart3, Boxes, CheckSquare, CreditCard, HandCoins, LifeBuoy, Server, FileText, FolderKanban, LayoutDashboard, LogOut, Menu, Settings, ShoppingCart, Target, Users, X, Package } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, ReactNode, useContext, useEffect, useState } from "react";
import { odoo } from "@/lib/api";
import { cn } from "@/lib/cn";

export type Me = { id: number; name: string; login: string; company: string; currency: string; groups: Record<string, boolean>; companies: { id: number; name: string }[]; accounting?: boolean };
const MeCtx = createContext<Me | null>(null);
export const useMe = () => useContext(MeCtx)!;

const NAV = [
  { href: "/", label: "Dashboard", icon: LayoutDashboard, short: "Home" },
  { href: "/leads", label: "Leads", icon: Target, short: "Leads" },
  { href: "/products", label: "Products & Services", icon: Package },
  { href: "/quotations", label: "Quotations", icon: FileText, short: "Quotes" },
  { href: "/customers", label: "Customers", icon: Users },
  { href: "/projects", label: "Projects", icon: FolderKanban, short: "Projects" },
  { href: "/tasks", label: "Project Tasks", icon: CheckSquare, short: "Tasks" },
  { href: "/modules", label: "Project Modules", icon: Boxes },
  { href: "/purchases", label: "Purchases & Outsourcing", icon: ShoppingCart, roles: ["admin", "project_manager", "accountant", "viewer"] },
  { href: "/payments", label: "Payments", icon: CreditCard, roles: ["admin", "project_manager", "accountant", "viewer", "sales_manager"] },
  { href: "/support", label: "Support Tickets", icon: LifeBuoy, roles: ["admin", "sales_manager", "project_manager", "accountant", "viewer"] },
  { href: "/services", label: "Services & Renewals", icon: Server, roles: ["admin", "sales_manager", "project_manager", "accountant", "viewer"] },
  { href: "/referrers", label: "Referrals & Commission", icon: HandCoins, roles: ["admin", "sales_manager", "project_manager", "accountant", "viewer"] },
  { href: "/reports", label: "Reports", icon: BarChart3, roles: ["admin", "sales_manager", "project_manager", "accountant", "viewer"] },
  { href: "/configuration", label: "Configuration", icon: Settings, roles: ["admin", "sales_manager"] },
];

export function Shell({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [open, setOpen] = useState(false);
  const path = usePathname();
  const router = useRouter();
  useEffect(() => { odoo<Me>("me").then(setMe).catch(() => router.replace("/login")); }, [router]);
  useEffect(() => setOpen(false), [path]);
  if (!me) return <div className="min-h-screen grid place-items-center text-cool">Loading...</div>;
  const items = NAV.filter((n) => !n.roles || n.roles.some((r) => me.groups[r]));
  const active = (h: string) => (h === "/" ? path === "/" : path.startsWith(h));
  async function logout() { await fetch("/api/auth/logout", { method: "POST" }); router.replace("/login"); }
  const bottom = items.filter((n) => n.short).slice(0, 5);
  const Nav = () => (
    <nav className="flex-1 overflow-y-auto px-3 py-2 space-y-1">
      {items.map(({ href, label, icon: Icon }) => (
        <Link key={href} href={href} className={cn("flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm", active(href) ? "bg-emerald text-white" : "text-white/80 hover:bg-navy-700")}>
          <Icon size={18} /> {label}
        </Link>
      ))}
    </nav>
  );
  return (
    <MeCtx.Provider value={me}>
      <div className="min-h-screen md:flex">
        <aside className="hidden md:flex w-64 shrink-0 flex-col bg-navy text-white h-screen sticky top-0">
          <div className="px-5 py-5 flex items-center gap-2.5 text-lg font-semibold tracking-tight"><img src="/logo-light.png" alt="" className="h-8 w-8" />Otomater <span className="text-[#4cc9a4]">CRM</span></div>
          <Nav />
          <div className="p-3 border-t border-white/10 text-xs">
            <div className="px-2 pb-2 text-white/70 truncate">{me.name} - {me.company}</div>
            <button onClick={logout} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-white/80 hover:bg-navy-700"><LogOut size={16} /> Sign out</button>
          </div>
        </aside>
        <div className="flex-1 min-w-0 flex flex-col">
          <header className="md:hidden sticky top-0 z-30 flex items-center justify-between bg-navy text-white px-4 h-14">
            <span className="flex items-center gap-2 font-semibold"><img src="/logo-light.png" alt="" className="h-7 w-7" />Otomater <span className="text-[#4cc9a4]">CRM</span></span>
            <button aria-label="Menu" onClick={() => setOpen(true)} className="p-2 -mr-2"><Menu size={22} /></button>
          </header>
          {open && (
            <div className="md:hidden fixed inset-0 z-40 bg-navy text-white flex flex-col">
              <div className="flex items-center justify-between px-4 h-14"><span className="font-semibold">Menu</span><button aria-label="Close menu" onClick={() => setOpen(false)} className="p-2 -mr-2"><X size={22} /></button></div>
              <Nav />
              <button onClick={logout} className="m-3 flex items-center gap-2 rounded-lg px-3 py-3 text-white/80 border border-white/20"><LogOut size={16} /> Sign out ({me.name})</button>
            </div>
          )}
          <main className="flex-1 p-4 md:p-6 pb-24 md:pb-6 max-w-[1400px] w-full mx-auto">{children}</main>
          <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-white border-t border-cool-light grid safe-bottom" style={{ gridTemplateColumns: `repeat(${bottom.length},1fr)` }}>
            {bottom.map(({ href, short, icon: Icon }) => (
              <Link key={href} href={href} className={cn("flex flex-col items-center gap-0.5 py-2 text-[11px]", active(href) ? "text-emerald font-medium" : "text-navy/60")}>
                <Icon size={20} />{short}
              </Link>
            ))}
          </nav>
        </div>
      </div>
    </MeCtx.Provider>
  );
}
