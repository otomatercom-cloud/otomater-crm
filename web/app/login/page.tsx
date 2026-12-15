"use client";
import { useRouter } from "next/navigation";
import { FormEvent, useState } from "react";
import { Alert, Button, Card, Input, Label } from "@/components/ui";

export default function LoginPage() {
  const router = useRouter();
  const [login, setLogin] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setError("");
    const res = await fetch("/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ login, password }) });
    const json = await res.json().catch(() => ({}));
    setBusy(false);
    if (json.ok) { router.replace("/"); router.refresh(); } else setError(json.error || "Login failed.");
  }
  return (
    <div className="min-h-screen grid place-items-center bg-navy p-4">
      <Card className="w-full max-w-sm p-6 space-y-4">
        <div>
          <img src="/logo.png" alt="Otomater" className="h-14 w-14 mb-3" />
          <h1 className="text-2xl font-semibold">Otomater <span className="text-emerald">CRM</span></h1>
          <p className="text-sm text-navy/60">Sign in with your Odoo account</p>
        </div>
        {error && <Alert>{error}</Alert>}
        <form onSubmit={submit} className="space-y-3">
          <div><Label htmlFor="login">Login</Label><Input id="login" autoComplete="username" value={login} onChange={(e) => setLogin(e.target.value)} required /></div>
          <div><Label htmlFor="pw">Password</Label><Input id="pw" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required /></div>
          <Button className="w-full" disabled={busy}>{busy ? "Signing in..." : "Sign in"}</Button>
        </form>
      </Card>
    </div>
  );
}
