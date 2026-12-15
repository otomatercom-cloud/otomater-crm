"use client";
import { useEffect, useState } from "react";
import { Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { M2OSelect } from "@/components/fields";
import { Alert, Card, Input, Label, PageHeader, Progress, Spinner } from "@/components/ui";
import { errMsg, m2oId, money, odoo } from "@/lib/api";

const PAL = ["#1F7A63", "#081C2D", "#9AA3A8", "#3b82a6", "#d6a23a", "#b4533c", "#6b7f8c"];

function Kpi({ label, value, tone }: { label: string; value: string | number; tone?: "green" | "red" | "amber" }) {
  return (
    <Card className="p-3 md:p-4">
      <div className="text-xs text-navy/60">{label}</div>
      <div className={`mt-1 text-xl md:text-2xl font-semibold tabular-nums ${tone === "red" ? "text-red-600" : tone === "amber" ? "text-amber-600" : tone === "green" ? "text-emerald" : ""}`}>{value}</div>
    </Card>
  );
}
const ChartCard = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <Card className="p-4"><h3 className="text-sm font-semibold mb-3">{title}</h3><div className="h-60">{children}</div></Card>
);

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
      <PageHeader title="Dashboard" subtitle="Live figures from Odoo" />
      <Card className="p-3 mb-4 grid grid-cols-2 md:grid-cols-4 gap-3">
        <div><Label>From</Label><Input type="date" value={f.date_from} onChange={(e) => setF({ ...f, date_from: e.target.value })} /></div>
        <div><Label>To</Label><Input type="date" value={f.date_to} onChange={(e) => setF({ ...f, date_to: e.target.value })} /></div>
        <div><Label>Salesperson</Label><M2OSelect relation="res.users" value={f.user} onChange={(v) => setF({ ...f, user: v })} /></div>
        <div><Label>Product</Label><M2OSelect relation="otm.product" value={f.product} onChange={(v) => setF({ ...f, product: v })} /></div>
      </Card>
      {err && <Alert>{err}</Alert>}
      {!d ? <Spinner /> : (
        <div className="space-y-4">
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
          <div className="grid md:grid-cols-2 gap-4">
            <ChartCard title="Monthly Lead Generation">
              <ResponsiveContainer><BarChart data={c.monthly_leads}><CartesianGrid strokeDasharray="3 3" stroke="#e3e7ea" /><XAxis dataKey="label" fontSize={11} /><YAxis allowDecimals={false} fontSize={11} /><Tooltip /><Bar dataKey="value" name="Leads" fill="#1F7A63" radius={[4, 4, 0, 0]} /></BarChart></ResponsiveContainer>
            </ChartCard>
            <Card className="p-4">
              <h3 className="text-sm font-semibold mb-3">Lead Conversion Rate</h3>
              <div className="h-60 grid place-items-center text-center">
                <div><div className="text-5xl font-semibold text-emerald">{c.lead_conversion.rate}%</div>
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
              <h3 className="text-sm font-semibold mb-3">Project Progress</h3>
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
