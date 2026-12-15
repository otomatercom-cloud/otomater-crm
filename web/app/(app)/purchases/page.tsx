"use client";
import { EntityPage } from "@/components/entitypage";
import { useMe } from "@/components/shell";
import { Button } from "@/components/ui";
import { callMethod } from "@/lib/api";
import { expenseCols, expenseFields } from "@/lib/entities";

export default function Page() {
  const me = useMe();
  const approver = me.groups.admin || me.groups.accountant || me.groups.project_manager;
  const act = async (id: number, m: string, reload: () => void) => { try { await callMethod("otm.project.expense", id, m); reload(); } catch (e: any) { alert(e.message); } };
  return <EntityPage title="Purchases & Outsourcing" model="otm.project.expense" cols={expenseCols} fields={expenseFields} search={["name", "project_id", "vendor_id"]}
    defaults={{ purchase_date: new Date().toISOString().slice(0, 10), tax_amount: 0 }} canCreate={approver} canEdit={approver} currency={me.currency}
    rowActions={(r, reload) => (
      <div className="flex gap-1.5 flex-wrap">
        {["draft", "rejected"].includes(r.approval_status) && <Button size="sm" variant="outline" onClick={() => act(r.id, "action_submit", reload)}>Submit</Button>}
        {approver && r.approval_status === "pending" && <><Button size="sm" onClick={() => act(r.id, "action_approve", reload)}>Approve</Button><Button size="sm" variant="outline" onClick={() => act(r.id, "action_reject", reload)}>Reject</Button></>}
        {approver && r.approval_status === "approved" && r.payment_status !== "paid" && <Button size="sm" variant="outline" onClick={() => act(r.id, "action_mark_paid", reload)}>Mark Paid</Button>}
      </div>
    )} />;
}
