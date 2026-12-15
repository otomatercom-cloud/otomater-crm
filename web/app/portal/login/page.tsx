"use client";
import { useRouter } from "next/navigation";
import { FormEvent, useState } from "react";
import { Alert, Button, Card, Input, Label } from "@/components/ui";
import { portal } from "@/lib/portal";

export default function PortalLogin() {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError("");
    try { await portal("login", { code, password }); router.replace("/portal"); router.refresh(); }
    catch (err) { setError(err instanceof Error ? err.message : "Login failed."); }
    setBusy(false);
  }
  return (
    <div className="min-h-screen grid place-items-center bg-gradient-to-br from-navy via-[#0c4448] to-emerald p-4">
      <Card className="w-full max-w-sm p-6 space-y-4">
        <div>
          <img src="/logo.png" alt="Otomater" className="h-14 w-14 mb-3" />
          <h1 className="text-2xl font-semibold">Customer <span className="text-emerald">Portal</span></h1>
          <p className="text-sm text-navy/60">Sign in with your Service Code to track your project and get support.</p>
        </div>
        {error && <Alert>{error}</Alert>}
        <form onSubmit={submit} className="space-y-3">
          <div><Label htmlFor="code">Service Code</Label><Input id="code" autoCapitalize="characters" autoComplete="username" placeholder="OTM-XXXXXX" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} required /></div>
          <div><Label htmlFor="pw">Password</Label><Input id="pw" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required /></div>
          <Button className="w-full" disabled={busy}>{busy ? "Signing in..." : "Sign in"}</Button>
        </form>
        <p className="text-xs text-navy/50">Your Service Code and password were shared by Otomater when your project started.</p>
      </Card>
    </div>
  );
}
