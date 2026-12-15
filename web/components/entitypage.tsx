"use client";
import { Plus } from "lucide-react";
import { ReactNode, useState } from "react";
import { Col, DataList } from "@/components/datalist";
import { FieldDef, RecordForm } from "@/components/fields";
import { Button, Modal, PageHeader } from "@/components/ui";

/** Generic list + create/edit modal page for simple Odoo models. */
export function EntityPage({ title, model, cols, fields, search = ["display_name"], domain, defaults, canCreate = true, canEdit = true, order, extra, rowActions, currency }: {
  title: string; model: string; cols: Col[]; fields: FieldDef[]; search?: string[]; domain?: any[]; defaults?: any;
  canCreate?: boolean; canEdit?: boolean; order?: string; extra?: ReactNode; currency?: string;
  rowActions?: (r: any, reload: () => void) => ReactNode;
}) {
  const [edit, setEdit] = useState<number | "new" | null>(null);
  const [tick, setTick] = useState(0);
  return (
    <div>
      <PageHeader title={title} actions={<>{extra}{canCreate && <Button onClick={() => setEdit("new")}><Plus size={16} /> New</Button>}</>} />
      <DataList model={model} columns={cols} domain={domain} searchFields={search} order={order} reloadKey={tick} currency={currency}
        onRow={canEdit ? (r) => setEdit(r.id) : undefined} rowActions={rowActions} />
      <Modal open={edit !== null} onClose={() => setEdit(null)} title={edit === "new" ? `New - ${title}` : `Edit - ${title}`} wide>
        {edit !== null && (
          <RecordForm model={model} fields={fields} id={edit === "new" ? undefined : edit} defaults={defaults}
            onSaved={() => { setEdit(null); setTick((t) => t + 1); }} onCancel={() => setEdit(null)} />
        )}
      </Modal>
    </div>
  );
}
