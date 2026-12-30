/** The owner's list of invitations and testers, inside the administration page. */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { resolveApiUrl } from "@/lib/queryClient";

interface Invite { id: string; label: string; expiresAt: number; revokedAt: number | null; usedAt: number | null }
interface Account { id: string; name: string; lastSeenAt: number; disabledAt: number | null }
interface Overview { now: number; invites: Invite[]; accounts: Account[] }
const day = (t: number) => new Date(t).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

export function AlphaAdmin({ adminKey }: { adminKey: string }) {
  const client = useQueryClient(), [label, setLabel] = useState(""), [days, setDays] = useState("14"), [secret, setSecret] = useState<{ what: string; value: string } | null>(null);
  const call = async (path: string, body?: object) => {
    const r = await fetch(resolveApiUrl(`/api/alpha/admin/${path}`), { method: body ? "POST" : "GET", headers: { "x-admin-key": adminKey, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.error ?? "Failed");
    return data;
  };
  const list = useQuery<Overview>({ queryKey: ["alpha-admin"], queryFn: () => call("overview") });
  const act = useMutation({
    mutationFn: ({ path, body = {} }: { path: string; body?: object; what?: string }) => call(path, body),
    onSuccess: (data, v) => { if (data.code || data.key) setSecret({ what: v.what ?? "", value: data.code ?? data.key }); void client.invalidateQueries({ queryKey: ["alpha-admin"] }); },
  });
  const status = (i: Invite) => (i.usedAt ? "used" : i.revokedAt ? "revoked" : i.expiresAt < (list.data?.now ?? 0) ? "expired" : `open until ${day(i.expiresAt)}`);
  return (
    <div className="space-y-4 text-sm" data-testid="alpha-admin">
      <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); act.mutate({ path: "invites", body: { label, days: Number(days) }, what: `Invitation for ${label || "a tester"}` }); setLabel(""); }}>
        <label className="grow">For whom<Input value={label} onChange={(e) => setLabel(e.target.value)} maxLength={80} data-testid="alpha-invite-label" /></label>
        <label>Valid days<Input type="number" min={1} max={60} value={days} onChange={(e) => setDays(e.target.value)} className="w-24" /></label>
        <Button type="submit" disabled={act.isPending} data-testid="alpha-invite">Create invitation</Button>
      </form>
      {secret && <p className="rounded border border-primary/50 p-3" role="status">{secret.what}. Shown only now: <strong className="select-all font-mono" data-testid="alpha-secret">{secret.value}</strong></p>}
      {(act.error || list.error) && <p role="alert" className="text-destructive">{((act.error ?? list.error) as Error).message}</p>}
      <ul className="space-y-1.5">{list.data?.accounts.map((a) => (
        <li key={a.id} className="flex flex-wrap items-center gap-2 border-t border-border pt-1.5"><span className="grow"><strong>{a.name}</strong> {a.disabledAt ? "(switched off)" : ""} <span className="text-muted-foreground">last sign-in {day(a.lastSeenAt)}</span></span>
          <Button size="sm" variant="outline" onClick={() => { if (window.confirm(`Give ${a.name} a new key? The old one stops working.`)) act.mutate({ path: `accounts/${a.id}/reset-key`, what: `New key for ${a.name}` }); }}>New key</Button>
          <Button size="sm" variant="outline" onClick={() => act.mutate({ path: `accounts/${a.id}/${a.disabledAt ? "enable" : "disable"}` })}>{a.disabledAt ? "Switch on" : "Switch off"}</Button></li>))}
      </ul>
      <ul className="space-y-1.5">{list.data?.invites.map((i) => (
        <li key={i.id} className="flex items-center gap-2 border-t border-border pt-1.5"><span className="grow">{i.label || "Invitation"} <span className="text-muted-foreground">{status(i)}</span></span>
          {!i.usedAt && !i.revokedAt && <Button size="sm" variant="outline" onClick={() => act.mutate({ path: `invites/${i.id}/revoke` })}>Revoke</Button>}</li>))}
      </ul>
    </div>
  );
}
