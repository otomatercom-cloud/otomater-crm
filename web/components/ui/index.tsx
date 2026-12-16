"use client";
import { cva, type VariantProps } from "class-variance-authority";
import { X } from "lucide-react";
import * as React from "react";
import { cn } from "@/lib/cn";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 rounded-lg text-sm font-medium transition-colors disabled:opacity-50 disabled:pointer-events-none min-h-[44px] md:min-h-[38px] px-4",
  {
    variants: {
      variant: {
        primary: "bg-emerald text-white hover:bg-emerald-dark",
        outline: "border border-cool bg-white text-navy hover:bg-soft",
        ghost: "text-navy hover:bg-soft",
        danger: "bg-red-600 text-white hover:bg-red-700",
      },
      size: { default: "", sm: "min-h-[36px] md:min-h-[32px] px-3 text-xs" },
    },
    defaultVariants: { variant: "primary", size: "default" },
  },
);
export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {}
export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(({ className, variant, size, ...p }, ref) => (
  <button ref={ref} className={cn(buttonVariants({ variant, size }), className)} {...p} />
));
Button.displayName = "Button";

export const Card = ({ className, ...p }: React.HTMLAttributes<HTMLDivElement>) => (
  <div className={cn("rounded-xl bg-white border border-emerald/40 shadow-card", className)} {...p} />
);

const input = "w-full rounded-lg border border-cool bg-white px-3 min-h-[44px] md:min-h-[38px] text-navy placeholder:text-cool focus:outline-none focus:ring-2 focus:ring-emerald/40 disabled:bg-soft";
export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(({ className, ...p }, ref) => (
  <input ref={ref} className={cn(input, className)} {...p} />
));
Input.displayName = "Input";
export const Textarea = ({ className, ...p }: React.TextareaHTMLAttributes<HTMLTextAreaElement>) => (
  <textarea className={cn(input, "py-2 min-h-[80px]", className)} {...p} />
);
export const Select = ({ className, ...p }: React.SelectHTMLAttributes<HTMLSelectElement>) => (
  <select className={cn(input, "pr-8", className)} {...p} />
);
export const Label = ({ className, ...p }: React.LabelHTMLAttributes<HTMLLabelElement>) => (
  <label className={cn("block text-xs font-medium text-navy/70 mb-1", className)} {...p} />
);

const TONES: Record<string, string> = {
  green: "bg-emerald-soft text-emerald-dark",
  amber: "bg-amber-100 text-amber-800",
  red: "bg-red-100 text-red-700",
  blue: "bg-sky-100 text-sky-800",
  gray: "bg-cool-light text-navy/70",
  navy: "bg-navy text-white",
};
const STATUS_TONE: Record<string, string> = {
  hot: "red", warm: "amber", cold: "blue", won: "green", lost: "gray",
  paid: "green", partial: "amber", pending: "gray", overdue: "red",
  accepted: "green", approved: "green", completed: "green", done: "green", passed: "green",
  rejected: "red", expired: "red", failed: "red", blocked: "red", cancelled: "red",
  sent: "blue", viewed: "blue", submitted: "blue", in_progress: "blue", review: "amber", draft: "gray",
  revised: "gray", todo: "gray", unpaid: "amber",
};
export const Badge = ({ tone, children, className }: { tone?: string; children: React.ReactNode; className?: string }) => (
  <span className={cn("inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap", TONES[tone || "gray"], className)}>{children}</span>
);
export const StatusBadge = ({ value, label }: { value: string; label?: string }) => (
  <Badge tone={STATUS_TONE[value] || "gray"}>{label || String(value || "").replace(/_/g, " ")}</Badge>
);

export const Progress = ({ value }: { value: number }) => (
  <div className="flex items-center gap-2 min-w-[90px]">
    <div className="h-2 flex-1 rounded-full bg-cool-light overflow-hidden">
      <div className="h-full bg-emerald" style={{ width: `${Math.min(100, Math.max(0, value || 0))}%` }} />
    </div>
    <span className="text-xs tabular-nums text-navy/70">{Math.round(value || 0)}%</span>
  </div>
);

export function Modal({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: string; children: React.ReactNode; wide?: boolean }) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-navy/50 p-0 md:p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}
        className={cn("bg-white w-full max-h-[92vh] overflow-y-auto rounded-t-2xl md:rounded-xl shadow-xl", wide ? "md:max-w-3xl" : "md:max-w-lg")}>
        <div className="flex items-center justify-between px-4 py-3 border-b border-cool-light sticky top-0 bg-white z-10">
          <h3 className="font-semibold">{title}</h3>
          <button onClick={onClose} aria-label="Close" className="p-2 -mr-2 rounded hover:bg-soft"><X size={18} /></button>
        </div>
        <div className="p-4">{children}</div>
      </div>
    </div>
  );
}

export const PageHeader = ({ title, actions, subtitle }: { title: string; actions?: React.ReactNode; subtitle?: string }) => (
  <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
    <div>
      <h1 className="text-xl md:text-2xl font-semibold">{title}</h1>
      {subtitle && <p className="text-sm text-navy/60">{subtitle}</p>}
    </div>
    <div className="flex flex-wrap gap-2">{actions}</div>
  </div>
);

export const Alert = ({ tone = "red", children }: { tone?: "red" | "amber" | "green"; children: React.ReactNode }) => (
  <div className={cn("rounded-lg px-3 py-2 text-sm border", tone === "red" && "bg-red-50 border-red-200 text-red-800", tone === "amber" && "bg-amber-50 border-amber-200 text-amber-900", tone === "green" && "bg-emerald-soft border-emerald/30 text-emerald-dark")}>{children}</div>
);

export const Empty = ({ text = "Nothing here yet." }: { text?: string }) => (
  <div className="text-center text-sm text-cool py-10">{text}</div>
);
export const Spinner = () => <div className="py-10 text-center text-sm text-cool">Loading...</div>;
