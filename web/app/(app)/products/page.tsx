"use client";
import { EntityPage } from "@/components/entitypage";
import { useMe } from "@/components/shell";
import { productCols, productFields } from "@/lib/entities";

export default function Page() {
  const me = useMe();
  const admin = me.groups.admin || me.groups.sales_manager;
  return <EntityPage title="Products & Services" model="otm.product" cols={productCols} fields={productFields}
    search={["name", "code"]} defaults={{ active: true, default_price: 0 }} canCreate={admin} canEdit={admin} currency={me.currency} />;
}
