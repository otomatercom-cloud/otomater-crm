from odoo import api, fields, models


def _label(v):
    if isinstance(v, (list, tuple)):
        return v[1] if len(v) > 1 else str(v[0])
    return v if v not in (False, None) else "Undefined"


class OtmDashboard(models.AbstractModel):
    _name = "otm.dashboard"
    _description = "Executive Dashboard"

    @api.model
    def _domains(self, f):
        f = f or {}
        ld, qd, pd, td = [], [], [], []
        if f.get("date_from"):
            ld.append(("lead_date", ">=", f["date_from"]))
            qd.append(("quote_date", ">=", f["date_from"]))
            pd.append(("create_date", ">=", f["date_from"]))
            td.append(("date", ">=", f["date_from"]))
        if f.get("date_to"):
            ld.append(("lead_date", "<=", f["date_to"]))
            qd.append(("quote_date", "<=", f["date_to"]))
            pd.append(("create_date", "<=", f["date_to"] + " 23:59:59"))
            td.append(("date", "<=", f["date_to"]))
        if f.get("user_id"):
            ld.append(("user_id", "=", int(f["user_id"])))
            qd.append(("lead_id.user_id", "=", int(f["user_id"])))
            pd.append(("lead_id.user_id", "=", int(f["user_id"])))
            td.append(("project_id.lead_id.user_id", "=", int(f["user_id"])))
        if f.get("product_id"):
            pid = int(f["product_id"])
            ld.append(("product_ids", "in", [pid]))
            qd.append(("line_ids.product_id", "=", pid))
            pd.append(("product_ids", "in", [pid]))
            td.append(("project_id.product_ids", "in", [pid]))
        return ld, qd, pd, td

    @api.model
    def get_data(self, filters=None):
        Lead, Quote, Project, Tx = (self.env["otm.lead"], self.env["otm.quotation"],
                                    self.env["otm.project"], self.env["otm.payment.transaction"])
        ld, qd, pd, td = self._domains(filters)
        total_leads = Lead.search_count(ld)

        def lc(extra):
            return Lead.search_count(ld + extra)

        confirmed = lc([("stage_code", "=", "confirmed")])
        q_sent = Quote.search_count(qd + [("sent_date", "!=", False)])
        q_acc = Quote.search_count(qd + [("state", "=", "accepted")])
        q_val = sum(Quote.search(qd + [("state", "in", ("submitted", "sent", "viewed", "accepted"))]).mapped("total"))
        projects = Project.search(pd)
        active = projects.filtered(lambda p: p.stage_code not in ("completed", "cancelled"))
        revenue = sum(projects.mapped("project_value"))
        received = sum(projects.mapped("amount_received"))
        kpis = {
            "total_leads": total_leads, "new_leads": lc([("stage_code", "=", "new")]),
            "hot_leads": lc([("quality", "=", "hot")]), "warm_leads": lc([("quality", "=", "warm")]),
            "cold_leads": lc([("quality", "=", "cold")]), "confirmed_leads": confirmed,
            "lost_leads": lc([("stage_code", "=", "lost")]),
            "quotations_sent": q_sent, "quotations_accepted": q_acc, "total_quotation_value": q_val,
            "active_projects": len(active),
            "completed_projects": len(projects.filtered(lambda p: p.stage_code == "completed")),
            "projects_in_development": len(projects.filtered(lambda p: p.stage_code in ("development", "testing", "dev_done"))),
            "projects_awaiting_payment": len(projects.filtered(lambda p: p.stage_code in ("awaiting_advance", "awaiting_second"))),
            "total_revenue": revenue, "total_received": received,
            "outstanding_payments": sum(projects.mapped("amount_pending")),
            "external_expenses": sum(projects.mapped("external_expense_total")),
            "estimated_profit": sum(projects.mapped("estimated_profit")),
        }
        charts = {}
        g = Lead.formatted_read_group(ld, ["lead_date:month"], ["__count"], order="lead_date:month")
        charts["monthly_leads"] = [{"label": _label(r["lead_date:month"]), "value": r["__count"]} for r in g]
        charts["lead_conversion"] = {"rate": round(confirmed * 100.0 / total_leads, 1) if total_leads else 0.0,
                                     "confirmed": confirmed, "total": total_leads}
        g = Lead.formatted_read_group(ld, ["product_ids"], ["__count"])
        charts["product_leads"] = [{"label": _label(r["product_ids"]), "value": r["__count"]} for r in g]
        g = Quote.formatted_read_group(qd, ["state"], ["__count"])
        charts["quotation_conversion"] = [{"label": _label(r["state"]).title(), "value": r["__count"]} for r in g]
        g = Tx.formatted_read_group(td, ["date:month"], ["amount:sum"], order="date:month")
        charts["payment_collection"] = [{"label": _label(r["date:month"]), "value": r["amount:sum"]} for r in g]
        g = Project.formatted_read_group(pd, ["create_date:month"], ["project_value:sum"], order="create_date:month")
        charts["monthly_revenue"] = [{"label": _label(r["create_date:month"]), "value": r["project_value:sum"]} for r in g]
        g = Project.formatted_read_group(pd, ["stage_id"], ["__count"])
        charts["project_status"] = [{"label": _label(r["stage_id"]), "value": r["__count"]} for r in g]
        charts["project_progress"] = [{"label": p.name, "reference": p.reference, "value": p.progress}
                                      for p in active.sorted("progress", reverse=True)[:10]]
        return {"kpis": kpis, "charts": charts, "currency": self.env.company.currency_id.symbol}
