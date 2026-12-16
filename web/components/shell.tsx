"use client";
import { Bug, ServerCog, BarChart3, Boxes, CheckSquare, CreditCard, HandCoins, LifeBuoy, Server, FileText, FolderKanban, LayoutDashboard, LogOut, Menu, Settings, ShoppingCart, Target, Users, X, Package } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, ReactNode, useContext, useEffect, useState } from "react";
import { odoo, searchRead } from "@/lib/api";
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
  { href: "/bugs", label: "QC Bugs", icon: Bug },
  { href: "/modules", label: "Project Modules", icon: Boxes },
  { href: "/purchases", label: "Purchases & Outsourcing", icon: ShoppingCart, roles: ["admin", "project_manager", "accountant", "viewer"] },
  { href: "/payments", label: "Payments", icon: CreditCard, roles: ["admin", "project_manager", "accountant", "viewer", "sales_manager"] },
  { href: "/support", label: "Support Tickets", icon: LifeBuoy, roles: ["admin", "sales_manager", "project_manager", "accountant", "viewer"] },
  { href: "/service-requests", label: "Service Requests", icon: ServerCog },
  { href: "/services", label: "Services & Renewals", icon: Server, roles: ["admin", "sales_manager", "project_manager", "accountant", "viewer"] },
  { href: "/referrers", label: "Referrals & Commission", icon: HandCoins, roles: ["admin", "sales_manager", "project_manager", "accountant", "viewer"] },
  { href: "/reports", label: "Reports", icon: BarChart3, roles: ["admin", "sales_manager", "project_manager", "accountant", "viewer"] },
  { href: "/configuration", label: "Configuration", icon: Settings, roles: ["admin", "sales_manager"] },
];

type Alert_ = { id: number; name: string; subject: string; project: string; last: string; fresh: boolean };
const SEEN_KEY = "otm_support_seen";
const readSeen = (): Record<string, string> => { try { return JSON.parse(localStorage.getItem(SEEN_KEY) || "{}"); } catch { return {}; } };
const writeSeen = (m: Record<string, string>) => { try { localStorage.setItem(SEEN_KEY, JSON.stringify(m)); } catch { /* ignore */ } };

// Pop-up for staff when a customer opens a ticket or replies (polls every 30s).
function SupportAlerts() {
  const router = useRouter();
  const [items, setItems] = useState<Alert_[]>([]);
  useEffect(() => {
    let stop = false;
    let first = true;
    const beep = () => { try { const c = new (window.AudioContext || (window as any).webkitAudioContext)(); const o = c.createOscillator(); const g = c.createGain(); o.connect(g); g.connect(c.destination); o.frequency.value = 880; g.gain.value = 0.05; o.start(); o.stop(c.currentTime + 0.18); } catch { /* ignore */ } };
    async function poll() {
      try {
        const r = await searchRead("otm.support.ticket", [["needs_reply", "=", true]], ["name", "subject", "project_id", "last_activity", "from_portal"], 0, 20, "last_activity desc");
        if (stop) return;
        const seen = readSeen();
        const pending: Alert_[] = r.records.filter((t: any) => seen[t.id] !== t.last_activity).map((t: any) => ({
          id: t.id, name: t.name, subject: t.subject, project: Array.isArray(t.project_id) ? t.project_id[1] : "", last: t.last_activity, fresh: true }));
        setItems((old) => {
          const known = new Set(old.map((o) => o.id + o.last));
          const added = pending.filter((p) => !known.has(p.id + p.last));
          if (added.length && !first) {
            beep();
            try { if ("Notification" in window && Notification.permission === "granted") new Notification("New support request", { body: `${added[0].name}: ${added[0].subject}` }); } catch { /* ignore */ }
          }
          return pending;
        });
        first = false;
      } catch { /* no access or offline */ }
    }
    try { if ("Notification" in window && Notification.permission === "default") Notification.requestPermission(); } catch { /* ignore */ }
    poll();
    const timer = setInterval(poll, 30000);
    const vis = () => { if (document.visibilityState === "visible") poll(); };
    document.addEventListener("visibilitychange", vis);
    return () => { stop = true; clearInterval(timer); document.removeEventListener("visibilitychange", vis); };
  }, []);
  function ack(list: Alert_[]) {
    const seen = readSeen();
    list.forEach((a) => { seen[a.id] = a.last; });
    writeSeen(seen);
    setItems((old) => old.filter((o) => !list.some((a) => a.id === o.id)));
  }
  if (!items.length) return null;
  const top = items.slice(0, 3);
  return (
    <div className="fixed z-50 top-16 md:top-4 right-3 left-3 md:left-auto md:w-96 space-y-2">
      {top.map((a) => (
        <div key={a.id} className="rounded-xl bg-white shadow-xl border-l-4 border-emerald ring-1 ring-black/5 p-3">
          <div className="flex items-start gap-2">
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-emerald text-white"><LifeBuoy size={16} /></span>
            <div className="min-w-0 flex-1">
              <div className="text-xs text-cool">Customer support request - {a.name}</div>
              <div className="font-medium text-sm truncate">{a.subject}</div>
              <div className="text-xs text-navy/60 truncate">{a.project}</div>
            </div>
            <button aria-label="Dismiss" onClick={() => ack([a])} className="p-1 text-cool"><X size={16} /></button>
          </div>
          <div className="mt-2 flex gap-2">
            <button onClick={() => { ack([a]); router.push("/support"); }} className="rounded-lg bg-emerald px-3 py-1.5 text-xs font-medium text-white">Open tickets</button>
            <button onClick={() => ack([a])} className="rounded-lg border border-cool px-3 py-1.5 text-xs">Dismiss</button>
          </div>
        </div>
      ))}
      {items.length > 3 && <button onClick={() => ack(items)} className="w-full rounded-lg bg-navy text-white text-xs py-2">+{items.length - 3} more - dismiss all</button>}
    </div>
  );
}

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
        {(me.groups.admin || me.groups.sales_manager || me.groups.project_manager || me.groups.accountant || me.groups.viewer) && <SupportAlerts />}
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
