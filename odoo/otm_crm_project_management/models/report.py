import base64
import io

from odoo import _, api, fields, models
from odoo.exceptions import UserError


def col(key, label, kind="text"):
    return {"key": key, "label": label, "kind": kind}


class OtmReport(models.AbstractModel):
    _name = "otm.report"
    _description = "Report Engine"

    REPORTS = [
        ("lead", "Lead Report"), ("product_lead", "Product-wise Lead Report"),
        ("salesperson", "Salesperson Performance"), ("quotation", "Quotation Report"),
        ("customer_sales", "Customer-wise Sales"), ("collection", "Payment Collection Report"),
        ("outstanding", "Outstanding Payment Report"), ("project_progress", "Project Progress Report"),
        ("task", "Project Task Report"), ("module", "Project Module Completion Report"),
        ("expense", "Project External Expense Report"), ("profitability", "Project Profitability Report"),
    ]

    @api.model
    def list_reports(self):
        return [{"code": c, "name": n} for c, n in self.REPORTS]

    @api.model
    def _range(self, field, f):
        d = []
        if f.get("date_from"):
            d.append((field, ">=", f["date_from"]))
        if f.get("date_to"):
            d.append((field, "<=", f["date_to"]))
        return d

    @api.model
    def run(self, code, filters=None):
        f = filters or {}
        fn = getattr(self, "_r_%s" % code, None)
        if not fn:
            raise UserError(_("Unknown report."))
        title, cols, rows = fn(f)
        return {"code": code, "title": title, "columns": cols, "rows": rows,
                "company": self.env.company.name, "generated": str(fields.Datetime.now())}

    # --------------------------------------------------------------- reports
    def _r_lead(self, f):
        d = self._range("lead_date", f)
        if f.get("user_id"):
            d.append(("user_id", "=", int(f["user_id"])))
        rows = [{"ref": l.name, "date": str(l.lead_date), "contact": l.contact_name, "company": l.company_name or "",
                 "mobile": l.mobile, "source": l.source_id.name or "", "salesperson": l.user_id.name or "",
                 "quality": l.quality, "stage": l.stage_id.name,
                 "products": ", ".join(l.product_ids.mapped("name"))} for l in self.env["otm.lead"].search(d)]
        return "Lead Report", [col("ref", "Reference"), col("date", "Date"), col("contact", "Contact"),
                               col("company", "Company"), col("mobile", "Mobile"), col("source", "Source"),
                               col("salesperson", "Salesperson"), col("quality", "Quality"), col("stage", "Stage"),
                               col("products", "Products")], rows

    def _r_product_lead(self, f):
        d = self._range("lead_date", f)
        out = {}
        for l in self.env["otm.lead"].search(d):
            for p in (l.product_ids or [False]):
                r = out.setdefault(p.name if p else "No product", {"product": p.name if p else "No product",
                                                                   "leads": 0, "confirmed": 0, "lost": 0})
                r["leads"] += 1
                r["confirmed"] += l.stage_code == "confirmed"
                r["lost"] += l.stage_code == "lost"
        rows = list(out.values())
        for r in rows:
            r["conversion"] = round(r["confirmed"] * 100.0 / r["leads"], 1) if r["leads"] else 0
        return "Product-wise Lead Report", [col("product", "Product"), col("leads", "Leads", "num"),
                                            col("confirmed", "Confirmed", "num"), col("lost", "Lost", "num"),
                                            col("conversion", "Conversion %", "num")], rows

    def _r_salesperson(self, f):
        d = self._range("lead_date", f)
        out = {}
        for l in self.env["otm.lead"].search(d):
            r = out.setdefault(l.user_id.id, {"salesperson": l.user_id.name or "Unassigned", "leads": 0,
                                              "hot": 0, "confirmed": 0, "lost": 0, "value": 0.0})
            r["leads"] += 1
            r["hot"] += l.quality == "hot"
            r["confirmed"] += l.stage_code == "confirmed"
            r["lost"] += l.stage_code == "lost"
            r["value"] += sum(l.quotation_ids.filtered(lambda q: q.state == "accepted").mapped("total"))
        rows = list(out.values())
        for r in rows:
            r["conversion"] = round(r["confirmed"] * 100.0 / r["leads"], 1) if r["leads"] else 0
        return "Salesperson Performance", [col("salesperson", "Salesperson"), col("leads", "Leads", "num"),
                                           col("hot", "Hot", "num"), col("confirmed", "Confirmed", "num"),
                                           col("lost", "Lost", "num"), col("conversion", "Conversion %", "num"),
                                           col("value", "Accepted Value", "num")], rows

    def _r_quotation(self, f):
        d = self._range("quote_date", f)
        rows = [{"ref": q.name, "date": str(q.quote_date), "customer": q.customer_company or q.customer_name or "",
                 "salesperson": q.user_id.name or "", "state": q.state, "valid": str(q.validity_date or ""),
                 "total": q.total} for q in self.env["otm.quotation"].search(d)]
        return "Quotation Report", [col("ref", "Quotation"), col("date", "Date"), col("customer", "Customer"),
                                    col("salesperson", "Salesperson"), col("state", "Status"), col("valid", "Valid Until"),
                                    col("total", "Total", "num")], rows

    def _r_customer_sales(self, f):
        out = {}
        for p in self.env["otm.project"].search(self._range("create_date", f)):
            r = out.setdefault(p.partner_id.id, {"customer": p.partner_id.name, "projects": 0, "value": 0.0, "received": 0.0})
            r["projects"] += 1
            r["value"] += p.project_value
            r["received"] += p.amount_received
        rows = list(out.values())
        for r in rows:
            r["pending"] = r["value"] - r["received"]
        return "Customer-wise Sales", [col("customer", "Customer"), col("projects", "Projects", "num"),
                                       col("value", "Sales Value", "num"), col("received", "Received", "num"),
                                       col("pending", "Pending", "num")], rows

    def _r_collection(self, f):
        rows = [{"date": str(t.date), "project": t.project_id.reference, "customer": t.project_id.partner_id.name,
                 "milestone": t.milestone_id.name, "amount": t.amount, "method": t.method,
                 "reference": t.reference or ""} for t in self.env["otm.payment.transaction"].search(self._range("date", f), order="date")]
        return "Payment Collection Report", [col("date", "Date"), col("project", "Project"), col("customer", "Customer"),
                                             col("milestone", "Milestone"), col("amount", "Amount", "num"),
                                             col("method", "Method"), col("reference", "Reference")], rows

    def _r_outstanding(self, f):
        ms = self.env["otm.payment.milestone"].search([("payment_status", "!=", "paid")])
        rows = [{"project": m.project_id.reference, "customer": m.project_id.partner_id.name, "milestone": m.name,
                 "due": str(m.due_date or ""), "expected": m.expected_amount, "paid": m.paid_amount,
                 "pending": m.pending_amount, "status": m.payment_status} for m in ms]
        return "Outstanding Payment Report", [col("project", "Project"), col("customer", "Customer"),
                                              col("milestone", "Milestone"), col("due", "Due Date"),
                                              col("expected", "Expected", "num"), col("paid", "Paid", "num"),
                                              col("pending", "Pending", "num"), col("status", "Status")], rows

    def _r_project_progress(self, f):
        rows = [{"ref": p.reference, "name": p.name, "customer": p.partner_id.name, "manager": p.manager_id.name or "",
                 "stage": p.stage_id.name, "progress": p.progress, "received": p.amount_received,
                 "value": p.project_value} for p in self.env["otm.project"].search(self._range("create_date", f))]
        return "Project Progress Report", [col("ref", "Reference"), col("name", "Project"), col("customer", "Customer"),
                                           col("manager", "Manager"), col("stage", "Status"), col("progress", "Progress %", "num"),
                                           col("value", "Value", "num"), col("received", "Received", "num")], rows

    def _r_task(self, f):
        rows = [{"ref": t.reference, "task": t.name, "project": t.project_id.reference, "module": t.module_id.name or "",
                 "employee": t.user_id.name or "", "status": t.status, "deadline": str(t.deadline or ""),
                 "est": t.estimated_hours, "act": t.actual_hours, "progress": t.progress}
                for t in self.env["otm.project.task"].search([])]
        return "Project Task Report", [col("ref", "Task"), col("task", "Name"), col("project", "Project"),
                                       col("module", "Module"), col("employee", "Assigned"), col("status", "Status"),
                                       col("deadline", "Deadline"), col("est", "Est. Hours", "num"),
                                       col("act", "Actual Hours", "num"), col("progress", "Progress %", "num")], rows

    def _r_module(self, f):
        rows = [{"project": m.project_id.reference, "module": m.name, "developer": m.developer_id.name or "",
                 "status": m.status, "testing": m.testing_status, "approval": m.approval_status,
                 "progress": m.progress, "est": m.estimated_hours, "act": m.actual_hours}
                for m in self.env["otm.project.module"].search([])]
        return "Project Module Completion Report", [col("project", "Project"), col("module", "Module"),
                                                    col("developer", "Developer"), col("status", "Status"),
                                                    col("testing", "Testing"), col("approval", "Approval"),
                                                    col("progress", "Progress %", "num"), col("est", "Est. Hours", "num"),
                                                    col("act", "Actual Hours", "num")], rows

    def _r_expense(self, f):
        rows = [{"project": e.project_id.reference, "date": str(e.purchase_date), "category": e.category_id.name,
                 "name": e.name, "vendor": e.vendor_id.name or "", "amount": e.amount, "tax": e.tax_amount,
                 "total": e.total_amount, "approval": e.approval_status, "payment": e.payment_status}
                for e in self.env["otm.project.expense"].search(self._range("purchase_date", f))]
        return "Project External Expense Report", [col("project", "Project"), col("date", "Date"),
                                                   col("category", "Category"), col("name", "Purchase"),
                                                   col("vendor", "Vendor"), col("amount", "Amount", "num"),
                                                   col("tax", "Tax", "num"), col("total", "Total", "num"),
                                                   col("approval", "Approval"), col("payment", "Payment")], rows

    def _r_profitability(self, f):
        rows = [{"ref": p.reference, "name": p.name, "revenue": p.project_value, "received": p.amount_received,
                 "external": p.external_expense_total, "internal": p.internal_cost, "cost": p.total_expense_cost,
                 "estimated": p.estimated_profit, "actual": p.actual_profit}
                for p in self.env["otm.project"].search(self._range("create_date", f))]
        return "Project Profitability Report", [col("ref", "Reference"), col("name", "Project"),
                                                col("revenue", "Revenue", "num"), col("received", "Received", "num"),
                                                col("external", "External Expenses", "num"),
                                                col("internal", "Internal Cost", "num"), col("cost", "Total Cost", "num"),
                                                col("estimated", "Estimated Profit", "num"),
                                                col("actual", "Actual Profit", "num")], rows

    # --------------------------------------------------------------- exports
    @api.model
    def export_xlsx(self, code, filters=None):
        import xlsxwriter
        data = self.run(code, filters)
        buf = io.BytesIO()
        wb = xlsxwriter.Workbook(buf, {"in_memory": True})
        ws = wb.add_worksheet(data["title"][:31])
        head = wb.add_format({"bold": True, "bg_color": "#081C2D", "font_color": "#FFFFFF", "border": 1})
        num = wb.add_format({"num_format": "#,##0.00", "border": 1})
        txt = wb.add_format({"border": 1})
        ws.write(0, 0, data["title"], wb.add_format({"bold": True, "font_size": 14}))
        ws.write(1, 0, "%s - %s" % (data["company"], data["generated"]))
        for ci, c in enumerate(data["columns"]):
            ws.write(3, ci, c["label"], head)
            ws.set_column(ci, ci, max(14, len(c["label"]) + 4))
        for ri, row in enumerate(data["rows"], start=4):
            for ci, c in enumerate(data["columns"]):
                v = row.get(c["key"], "")
                ws.write(ri, ci, v, num if c["kind"] == "num" else txt)
        wb.close()
        return {"filename": "%s.xlsx" % code, "data": base64.b64encode(buf.getvalue()).decode()}

    @api.model
    def export_pdf(self, code, filters=None):
        data = self.run(code, filters)
        pdf, _t = self.env["ir.actions.report"]._render_qweb_pdf("otm_crm_project_management.action_report_generic", [], data=data)
        return {"filename": "%s.pdf" % code, "data": base64.b64encode(pdf).decode()}
