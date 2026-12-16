"use client";
import { ChevronLeft, ChevronRight, Search } from "lucide-react";
import Link from "next/link";
import { ReactNode, useCallback, useEffect, useState } from "react";
import { fmtDate, m2oName, money, searchRead, errMsg } from "@/lib/api";
import { Alert, Card, Empty, Input, Progress, Spinner, StatusBadge } from "@/components/ui";

export type Col = {
  key: string; label: string;
  type?: "text" | "m2o" | "badge" | "money" | "date" | "progress" | "num" | "bool";
  mobile?: boolean; render?: (r: any) => ReactNode; selection?: Record<string, string>;
};
export const WIN_BORDER = { border: "2px solid transparent", background: "linear-gradient(#fff,#fff) padding-box, linear-gradient(135deg,#10b981,#0a2540) border-box" } as const;

export function cell(c: Col, r: any, cur = "") {
  if (c.render) return c.render(r);
  const v = r[c.key];
  switch (c.type) {
    case "m2o": return m2oName(v) || <span className="text-cool">-</span>;
    case "badge": return v ? <StatusBadge value={v} label={c.selection?.[v]} /> : "";
    case "money": return <span className="tabular-nums">{money(v, cur)}</span>;
    case "date": return fmtDate(v);
    case "progress": return <Progress value={v} />;
    case "bool": return v ? "Yes" : "No";
    case "num": return <span className="tabular-nums">{v}</span>;
    default: return Array.isArray(v) ? v.length : v === false || v == null ? <span className="text-cool">-</span> : String(v);
  }
}

export function DataList({ model, columns, domain = [], searchFields = [], order, href, onRow, pageSize = 20, reloadKey, extraFilters, rowActions, empty, currency, highlight }: {
  highlight?: (r: any) => boolean;
  model: string; columns: Col[]; domain?: any[]; searchFields?: string[]; order?: string;
  href?: (r: any) => string; onRow?: (r: any) => void; pageSize?: number; reloadKey?: any;
  extraFilters?: ReactNode; rowActions?: (r: any, reload: () => void) => ReactNode; empty?: string; currency?: string;
}) {
  const [q, setQ] = useState("");
  const [page, setPage] = useState(0);
  const [data, setData] = useState<{ total: number; records: any[] }>({ total: 0, records: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [tick, setTick] = useState(0);
  const dKey = JSON.stringify(domain);
  const load = useCallback(() => {
    setLoading(true);
    let d = [...domain];
    if (q.trim() && searchFields.length) {
      const terms = searchFields.map((f) => [f, "ilike", q.trim()]);
      d = [...d, ...Array(terms.length - 1).fill("|"), ...terms];
    }
    searchRead(model, d, ["id", ...columns.map((c) => c.key)], page * pageSize, pageSize, order)
      .then((r) => { setData(r); setError(""); })
      .catch((e) => setError(errMsg(e)))
      .finally(() => setLoading(false));
  }, [model, dKey, q, page, pageSize, order, columns.length]);
  useEffect(() => { load(); }, [load, reloadKey, tick]);
  useEffect(() => { setPage(0); }, [q, dKey]);
  const pages = Math.max(1, Math.ceil(data.total / pageSize));
  const wrap = (r: any, child: ReactNode) => (href ? <Link href={href(r)} className="contents">{child}</Link> : child);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2 items-center">
        {searchFields.length > 0 && (
          <div className="relative flex-1 min-w-[200px] max-w-md">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-cool" />
            <Input className="pl-9" placeholder="Search..." value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
        )}
        {extraFilters}
      </div>
      {error && <Alert>{error}</Alert>}
      <Card className="overflow-hidden">
        {loading && data.records.length === 0 ? <Spinner /> : data.records.length === 0 ? <Empty text={empty} /> : (
          <>
            {/* desktop table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-soft text-left text-xs uppercase text-navy/60">
                  <tr>{columns.map((c) => <th key={c.key} className="px-3 py-2 font-medium">{c.label}</th>)}{rowActions && <th />}</tr>
                </thead>
                <tbody>
                  {data.records.map((r) => {
                    const go = () => onRow?.(r);
                    return (
                      <tr key={r.id} onClick={onRow ? go : undefined} className={`border-t border-cool-light hover:bg-soft/70 cursor-pointer ${highlight?.(r) ? "bg-emerald-soft/40 shadow-[inset_4px_0_0_#10b981]" : ""}`}>
                        {columns.map((c, i) => (
                          <td key={c.key} className="px-3 py-2.5 align-middle">
                            {href && i === 0 ? <Link href={href(r)} className="font-medium text-emerald hover:underline">{cell(c, r, currency)}</Link> : cell(c, r, currency)}
                          </td>
                        ))}
                        {rowActions && <td className="px-3 py-2" onClick={(e) => e.stopPropagation()}>{rowActions(r, () => setTick((t) => t + 1))}</td>}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {/* mobile cards */}
            <ul className="md:hidden divide-y divide-cool-light">
              {data.records.map((r) => {
                const first = columns[0];
                const rest = columns.slice(1).filter((c) => c.mobile !== false).slice(0, 4);
                const body = (
                  <div className="p-3 space-y-1.5">
                    <div className="font-medium text-navy">{cell(first, r, currency)}</div>
                    {rest.map((c) => (
                      <div key={c.key} className="flex justify-between gap-3 text-sm">
                        <span className="text-navy/50">{c.label}</span><span className="text-right">{cell(c, r, currency)}</span>
                      </div>
                    ))}
                    {rowActions && <div onClick={(e) => e.stopPropagation()} className="pt-1">{rowActions(r, () => setTick((t) => t + 1))}</div>}
                  </div>
                );
                return <li key={r.id} onClick={onRow ? () => onRow(r) : undefined} className={highlight?.(r) ? "m-2 rounded-xl" : ""} style={highlight?.(r) ? WIN_BORDER : undefined}>{href ? <Link href={href(r)} className="block">{body}</Link> : body}</li>;
              })}
            </ul>
          </>
        )}
      </Card>
      {data.total > pageSize && (
        <div className="flex items-center justify-between text-sm">
          <span className="text-navy/60">{data.total} records</span>
          <div className="flex items-center gap-2">
            <button aria-label="Previous page" disabled={page === 0} onClick={() => setPage(page - 1)} className="p-2 rounded border border-cool disabled:opacity-40"><ChevronLeft size={16} /></button>
            <span>{page + 1} / {pages}</span>
            <button aria-label="Next page" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)} className="p-2 rounded border border-cool disabled:opacity-40"><ChevronRight size={16} /></button>
          </div>
        </div>
      )}
    </div>
  );
}
