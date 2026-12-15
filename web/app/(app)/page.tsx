"use client";
import { Bell, CalendarClock, CheckSquare, Landmark, FileText, FolderKanban, Phone, Sparkles, UserPlus } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { M2OSelect } from "@/components/fields";
import { useMe } from "@/components/shell";
import { Alert, Card, Input, Label, Progress, Spinner } from "@/components/ui";
import { errMsg, fmtDate, m2oId, money, odoo } from "@/lib/api";

const PAL = ["#1F7A63", "#081C2D", "#9AA3A8", "#3b82a6", "#d6a23a", "#b4533c", "#6b7f8c"];

function Kpi({ label, value, tone }: { label: string; value: string | number; tone?: "green" | "red" | "amber" }) {
  return (
    <Card className="p-3 md:p-4 border-l-4 border-l-emerald bg-gradient-to-br from-white to-emerald-soft/70">
      <div className="text-xs font-medium uppercase tracking-wide text-navy/60">{label}</div>
      <div className={`mt-1 text-xl md:text-2xl font-semibold tabular-nums ${tone === "red" ? "text-red-600" : tone === "amber" ? "text-amber-600" : tone === "green" ? "text-emerald" : ""}`}>{value}</div>
    </Card>
  );
}
const ChartCard = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <Card className="p-4"><h3 className="text-sm font-semibold text-navy mb-3 pb-2 border-b-2 border-transparent [border-image:linear-gradient(to_right,#081C2D,#1F7A63)_1]">{title}</h3><div className="h-60">{children}</div></Card>
);


const TONE: Record<string, string> = { red: "bg-red-500", amber: "bg-amber-500", green: "bg-emerald", blue: "bg-sky-500" };

function Panel({ icon, title, count, children }: { icon: React.ReactNode; title: string; count?: number; children: React.ReactNode }) {
  return (
    <Card className="overflow-hidden">
      <div className="flex items-center justify-between px-4 py-3 bg-gradient-to-r from-navy to-emerald text-white">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-white"><span className="text-[#8fe3c9]">{icon}</span>{title}</h3>
        {count !== undefined && <span className="rounded-full bg-white/20 px-2 py-0.5 text-xs font-medium text-white">{count}</span>}
      </div>
      <div className="max-h-72 overflow-auto divide-y divide-cool-light">{children}</div>
    </Card>
  );
}
const Empty = ({ text }: { text: string }) => <div className="px-4 py-6 text-center text-sm text-cool">{text}</div>;

function MyWork() {
  const [w, setW] = useState<any>(null);
  useEffect(() => { odoo("call", { model: "otm.dashboard", res_id: false, method: "get_my_work", args: [] }).then(setW).catch(() => setW({ followups: [], tasks: [], notifications: [] })); }, []);
  if (!w) return null;
  return (
    <div className="grid lg:grid-cols-3 gap-4">
      <Panel icon={<Phone size={16} />} title="Follow-ups" count={w.followups.length}>
        {w.followups.length === 0 && <Empty text="No follow-ups due this week." />}
        {w.followups.map((f: any) => (
          <Link key={f.id} href={`/leads/${f.id}`} className="flex items-center justify-between gap-3 px-4 py-2.5 hover:bg-soft">
            <div className="min-w-0"><div className="text-sm font-medium truncate">{f.name}{f.company && <span className="text-navy/50 font-normal"> - {f.company}</span>}</div>
              <div className="text-xs text-navy/60">{f.mobile}</div></div>
            <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${f.overdue ? "bg-red-100 text-red-700" : f.today ? "bg-amber-100 text-amber-700" : "bg-emerald-soft text-emerald"}`}>{f.overdue ? "Overdue " : f.today ? "Today " : ""}{fmtDate(f.date)}</span>
          </Link>
        ))}
      </Panel>
      <Panel icon={<CheckSquare size={16} />} title="My Tasks" count={w.tasks.length}>
        {w.tasks.length === 0 && <Empty text="No open tasks assigned to you." />}
        {w.tasks.map((t: any) => (
          <Link key={t.id} href={`/projects/${t.project_id}`} className="flex items-center justify-between gap-3 px-4 py-2.5 hover:bg-soft">
            <div className="min-w-0"><div className="text-sm font-medium truncate">{t.name}</div><div className="text-xs text-navy/60 truncate">{t.project}</div></div>
            <span className={`shrink-0 text-xs flex items-center gap-1 ${t.late ? "text-red-600 font-medium" : "text-navy/60"}`}><CalendarClock size={12} />{t.deadline ? fmtDate(t.deadline) : "No deadline"}</span>
          </Link>
        ))}
      </Panel>
      <Panel icon={<Bell size={16} />} title="Notifications" count={w.notifications.length}>
        {w.notifications.length === 0 && <Empty text="You are all caught up." />}
        {w.notifications.map((n: any, i: number) => (
          <Link key={i} href={n.link} className="flex items-start gap-3 px-4 py-2.5 hover:bg-soft">
            <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${TONE[n.level] || "bg-cool"}`} />
            <span className="text-sm">{n.text}</span>
          </Link>
        ))}
      </Panel>
    </div>
  );
}

function greeting(h: number) {
  if (h < 12) return "Good Morning";
  if (h < 17) return "Good Afternoon";
  return "Good Evening";
}

function Welcome({ k, cur }: { k?: any; cur?: string }) {
  const me = useMe();
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => { setNow(new Date()); const t = setInterval(() => setNow(new Date()), 60000); return () => clearInterval(t); }, []);
  const first = (me.name || "").split(" ")[0];
  const stats = k ? [
    { label: "Hot Leads", value: k.hot_leads },
    { label: "Awaiting Payment", value: k.projects_awaiting_payment },
    { label: "Outstanding", value: money(k.outstanding_payments, cur) },
  ] : [];
  return (
    <div className="relative overflow-hidden rounded-2xl border-2 border-emerald bg-gradient-to-r from-navy via-[#0c4448] to-emerald text-white shadow-card mb-4">
      <div className="absolute -right-16 -top-16 h-56 w-56 rounded-full bg-emerald/25 blur-2xl" aria-hidden />
      <div className="absolute right-24 -bottom-20 h-48 w-48 rounded-full bg-emerald/15 blur-2xl" aria-hidden />
      <div className="relative p-5 md:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
        <div>
          <div className="flex items-center gap-2 text-emerald-soft text-xs font-medium uppercase tracking-wider">
            <Sparkles size={14} className="text-[#6fd3b5]" />
            <span className="text-[#6fd3b5]">{now ? now.toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric" }) : ""}</span>
          </div>
          <h2 className="mt-1 text-2xl md:text-3xl font-semibold">{now ? greeting(now.getHours()) : "Welcome"}, {first}!</h2>
          <p className="mt-1 text-sm text-white/70">Here is how your business looks today.</p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Link href="/leads/new" className="inline-flex items-center gap-1.5 rounded-lg bg-emerald px-3 py-2 text-sm font-medium hover:bg-emerald-dark"><UserPlus size={15} /> New Lead</Link>
            <Link href="/quotations" className="inline-flex items-center gap-1.5 rounded-lg border border-white/30 px-3 py-2 text-sm hover:bg-white/10"><FileText size={15} /> Quotations</Link>
            <Link href="/projects" className="inline-flex items-center gap-1.5 rounded-lg border border-white/30 px-3 py-2 text-sm hover:bg-white/10"><FolderKanban size={15} /> Projects</Link>
          </div>
        </div>
        {stats.length > 0 && (
          <div className="grid grid-cols-3 gap-2 lg:w-[420px]">
            {stats.map((s) => (
              <div key={s.label} className="rounded-xl border border-emerald/60 bg-white/5 backdrop-blur px-3 py-3">
                <div className="text-[11px] uppercase tracking-wide text-white/60">{s.label}</div>
                <div className="mt-1 text-lg md:text-xl font-semibold tabular-nums truncate">{s.value}</div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export default function Dashboard() {
  const [f, setF] = useState<any>({ date_from: "", date_to: "", user: false, product: false });
  const [d, setD] = useState<any>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    const filters: any = {};
    if (f.date_from) filters.date_from = f.date_from;
    if (f.date_to) filters.date_to = f.date_to;
    if (f.user) filters.user_id = m2oId(f.user);
    if (f.product) filters.product_id = m2oId(f.product);
    odoo("call", { model: "otm.dashboard", res_id: false, method: "get_data", args: [filters] }).then((r) => { setD(r); setErr(""); }).catch((e) => setErr(errMsg(e)));
  }, [f]);
  const k = d?.kpis, c = d?.charts, cur = d?.currency || "";
  return (
    <div>
      <Welcome k={k} cur={cur} />
      <Card className="p-3 mb-4 border-t-4 border-t-emerald grid grid-cols-2 md:grid-cols-4 gap-3">
        <div><Label>From</Label><Input type="date" value={f.date_from} onChange={(e) => setF({ ...f, date_from: e.target.value })} /></div>
        <div><Label>To</Label><Input type="date" value={f.date_to} onChange={(e) => setF({ ...f, date_to: e.target.value })} /></div>
        <div><Label>Salesperson</Label><M2OSelect relation="res.users" value={f.user} onChange={(v) => setF({ ...f, user: v })} /></div>
        <div><Label>Product</Label><M2OSelect relation="otm.product" value={f.product} onChange={(v) => setF({ ...f, product: v })} /></div>
      </Card>
      {err && <Alert>{err}</Alert>}
      {!d ? <Spinner /> : (
        <div className="space-y-4">
          <MyWork />
          <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-5 gap-3">
            <Kpi label="Total Leads" value={k.total_leads} />
            <Kpi label="New Leads" value={k.new_leads} />
            <Kpi label="Hot Leads" value={k.hot_leads} tone="red" />
            <Kpi label="Warm Leads" value={k.warm_leads} tone="amber" />
            <Kpi label="Cold Leads" value={k.cold_leads} />
            <Kpi label="Confirmed Leads" value={k.confirmed_leads} tone="green" />
            <Kpi label="Lost Leads" value={k.lost_leads} />
            <Kpi label="Quotations Sent" value={k.quotations_sent} />
            <Kpi label="Quotations Accepted" value={k.quotations_accepted} tone="green" />
            <Kpi label="Total Quotation Value" value={money(k.total_quotation_value, cur)} />
            <Kpi label="Active Projects" value={k.active_projects} />
            <Kpi label="Completed Projects" value={k.completed_projects} tone="green" />
            <Kpi label="Projects in Development" value={k.projects_in_development} />
            <Kpi label="Projects Awaiting Payment" value={k.projects_awaiting_payment} tone="amber" />
            <Kpi label="Total Revenue" value={money(k.total_revenue, cur)} />
            <Kpi label="Total Amount Received" value={money(k.total_received, cur)} tone="green" />
            <Kpi label="Outstanding Payments" value={money(k.outstanding_payments, cur)} tone="red" />
            <Kpi label="External Project Expenses" value={money(k.external_expenses, cur)} />
            <Kpi label="Estimated Project Profit" value={money(k.estimated_profit, cur)} tone={k.estimated_profit < 0 ? "red" : "green"} />
          </div>
          {k.accounting && (
            <div>
              <h3 className="flex items-center gap-2 text-sm font-semibold text-navy mb-2"><Landmark size={16} className="text-emerald" /> Accounts <span className="text-xs font-normal text-navy/50">from Accounting - {k.acc_invoice_count} invoice(s)</span></h3>
              <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                <Kpi label="Invoiced" value={money(k.acc_invoiced, cur)} />
                <Kpi label="Received (Accounting)" value={money(k.acc_received, cur)} tone="green" />
                <Kpi label="Receivable (Due)" value={money(k.acc_outstanding, cur)} tone="amber" />
                <Kpi label="Overdue Invoices" value={money(k.acc_overdue, cur)} tone="red" />
                <Kpi label="Yet to Invoice" value={money(k.acc_unbilled, cur)} />
              </div>
              <div className="grid md:grid-cols-2 gap-4 mt-3">
                <ChartCard title="Invoiced vs Received (by month)">
                  <ResponsiveContainer><BarChart data={c.invoiced_vs_received}><CartesianGrid strokeDasharray="3 3" stroke="#e3e7ea" /><XAxis dataKey="label" fontSize={11} /><YAxis fontSize={11} /><Tooltip /><Legend /><Bar dataKey="invoiced" name="Invoiced" fill="#081C2D" radius={[4, 4, 0, 0]} /><Bar dataKey="received" name="Received" fill="#1F7A63" radius={[4, 4, 0, 0]} /></BarChart></ResponsiveContainer>
                </ChartCard>
                <ChartCard title="Invoice Status">
                  <ResponsiveContainer><PieChart><Pie data={c.invoice_status} dataKey="value" nameKey="label" innerRadius={45} outerRadius={80} label>{c.invoice_status.map((x: any, i: number) => <Cell key={i} fill={({ Paid: "#1F7A63", "Partially Paid": "#d6a23a", Unpaid: "#9AA3A8", Overdue: "#b4533c" } as any)[x.label] || PAL[i]} />)}</Pie><Legend /><Tooltip /></PieChart></ResponsiveContainer>
                </ChartCard>
              </div>
            </div>
          )}
          <div className="grid md:grid-cols-2 gap-4">
            <ChartCard title="Monthly Lead Generation">
              <ResponsiveContainer><BarChart data={c.monthly_leads}><CartesianGrid strokeDasharray="3 3" stroke="#e3e7ea" /><XAxis dataKey="label" fontSize={11} /><YAxis allowDecimals={false} fontSize={11} /><Tooltip /><Bar dataKey="value" name="Leads" fill="#1F7A63" radius={[4, 4, 0, 0]} /></BarChart></ResponsiveContainer>
            </ChartCard>
            <Card className="p-4">
              <h3 className="text-sm font-semibold text-navy mb-3 pb-2 border-b-2 border-transparent [border-image:linear-gradient(to_right,#081C2D,#1F7A63)_1]">Lead Conversion Rate</h3>
              <div className="h-60 grid place-items-center text-center">
                <div><div className="text-5xl font-semibold bg-gradient-to-r from-navy to-emerald bg-clip-text text-transparent">{c.lead_conversion.rate}%</div>
                  <div className="text-sm text-navy/60 mt-2">{c.lead_conversion.confirmed} confirmed of {c.lead_conversion.total} leads</div></div>
              </div>
            </Card>
            <ChartCard title="Product-wise Leads">
              <ResponsiveContainer><BarChart data={c.product_leads} layout="vertical"><CartesianGrid strokeDasharray="3 3" stroke="#e3e7ea" /><XAxis type="number" allowDecimals={false} fontSize={11} /><YAxis type="category" dataKey="label" width={110} fontSize={11} /><Tooltip /><Bar dataKey="value" name="Leads" fill="#081C2D" radius={[0, 4, 4, 0]} /></BarChart></ResponsiveContainer>
            </ChartCard>
            <ChartCard title="Quotation Conversion">
              <ResponsiveContainer><PieChart><Pie data={c.quotation_conversion} dataKey="value" nameKey="label" outerRadius={80} label>{c.quotation_conversion.map((_: any, i: number) => <Cell key={i} fill={PAL[i % PAL.length]} />)}</Pie><Legend /><Tooltip /></PieChart></ResponsiveContainer>
            </ChartCard>
            <ChartCard title="Monthly Revenue (project value)">
              <ResponsiveContainer><LineChart data={c.monthly_revenue}><CartesianGrid strokeDasharray="3 3" stroke="#e3e7ea" /><XAxis dataKey="label" fontSize={11} /><YAxis fontSize={11} /><Tooltip /><Line type="monotone" dataKey="value" name="Revenue" stroke="#081C2D" strokeWidth={2} /></LineChart></ResponsiveContainer>
            </ChartCard>
            <ChartCard title="Payment Collection">
              <ResponsiveContainer><BarChart data={c.payment_collection}><CartesianGrid strokeDasharray="3 3" stroke="#e3e7ea" /><XAxis dataKey="label" fontSize={11} /><YAxis fontSize={11} /><Tooltip /><Bar dataKey="value" name="Collected" fill="#1F7A63" radius={[4, 4, 0, 0]} /></BarChart></ResponsiveContainer>
            </ChartCard>
            <ChartCard title="Project Status Distribution">
              <ResponsiveContainer><PieChart><Pie data={c.project_status} dataKey="value" nameKey="label" innerRadius={45} outerRadius={80} label>{c.project_status.map((_: any, i: number) => <Cell key={i} fill={PAL[i % PAL.length]} />)}</Pie><Legend /><Tooltip /></PieChart></ResponsiveContainer>
            </ChartCard>
            <Card className="p-4">
              <h3 className="text-sm font-semibold text-navy mb-3 pb-2 border-b-2 border-transparent [border-image:linear-gradient(to_right,#081C2D,#1F7A63)_1]">Project Progress</h3>
              <div className="space-y-3 max-h-60 overflow-auto">
                {c.project_progress.length === 0 && <div className="text-sm text-cool">No active projects.</div>}
                {c.project_progress.map((p: any) => (
                  <div key={p.reference}><div className="text-xs mb-1 flex justify-between"><span className="truncate">{p.reference} - {p.label}</span></div><Progress value={p.value} /></div>
                ))}
              </div>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
