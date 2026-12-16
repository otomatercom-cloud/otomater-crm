from datetime import timedelta

from odoo import api, fields, models
from odoo.exceptions import AccessError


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

    @api.model
    def get_my_work(self):
        """Follow-ups, tasks and notifications for the logged-in user (record rules apply)."""
        env, uid = self.env, self.env.uid
        today = fields.Date.context_today(self)
        week = today + timedelta(days=7)
        user = env.user
        is_mgr = user.has_group("otm_crm_project_management.group_otm_admin") or \
            user.has_group("otm_crm_project_management.group_otm_project_manager")
        is_fin = is_mgr or user.has_group("otm_crm_project_management.group_otm_accountant")

        Lead, Task, Quote = env["otm.lead"], env["otm.project.task"], env["otm.quotation"]
        def safe(fn, default):
            try:
                return fn()
            except AccessError:
                return default

        fl = safe(lambda: Lead.search([("user_id", "=", uid), ("next_followup_date", "!=", False),
                                       ("next_followup_date", "<=", week), ("stage_code", "not in", ("lost", "confirmed"))],
                                      order="next_followup_date, id", limit=15), Lead)
        followups = [{
            "id": l.id, "name": l.contact_name, "company": l.company_name or "", "mobile": l.mobile,
            "date": str(l.next_followup_date), "overdue": l.next_followup_date < today,
            "today": l.next_followup_date == today, "quality": l.quality if "quality" in l._fields else "",
        } for l in fl]

        tasks_rec = safe(lambda: Task.search([("user_id", "=", uid), ("status", "!=", "done")], order="deadline, id", limit=15), Task)
        tasks = [{
            "id": t.id, "name": t.name, "project_id": t.project_id.id, "project": t.project_id.name,
            "deadline": str(t.deadline or ""), "late": bool(t.is_late), "status": t.status,
        } for t in tasks_rec]

        notes = []
        n_over = sum(1 for f in followups if f["overdue"])
        if n_over:
            notes.append({"level": "red", "text": "%d follow-up(s) overdue" % n_over, "link": "/leads"})
        n_today = sum(1 for f in followups if f["today"])
        if n_today:
            notes.append({"level": "amber", "text": "%d follow-up(s) due today" % n_today, "link": "/leads"})
        n_late = safe(lambda: Task.search_count([("user_id", "=", uid), ("is_late", "=", True)]), 0)
        if n_late:
            notes.append({"level": "red", "text": "%d of your task(s) are past deadline" % n_late, "link": "/tasks"})
        for q in safe(lambda: Quote.search([("state", "=", "accepted"), ("accepted_date", ">=", today - timedelta(days=3))], limit=5), Quote):
            notes.append({"level": "green", "text": "Quotation %s accepted" % q.name, "link": "/quotations/%d" % q.id})
        for q in safe(lambda: Quote.search([("state", "=", "viewed")], order="id desc", limit=3), Quote):
            notes.append({"level": "blue", "text": "Quotation %s was viewed by the customer" % q.name, "link": "/quotations/%d" % q.id})
        if is_fin:
            for m in safe(lambda: env["otm.payment.milestone"].search([("payment_status", "=", "overdue")], limit=5), env["otm.payment.milestone"]):
                notes.append({"level": "red", "text": "Payment overdue: %s - %s" % (m.project_id.name, m.name),
                              "link": "/projects/%d" % m.project_id.id})
            n_exp = safe(lambda: env["otm.project.expense"].search_count([("approval_status", "=", "pending")]), 0)
            if n_exp:
                notes.append({"level": "amber", "text": "%d purchase(s) waiting for approval" % n_exp, "link": "/purchases"})
        SR = env["otm.service.request"]
        for state, who, txt in (("pending", "admin", "service request(s) waiting for management approval"),
                                ("approved", "accountant", "service request(s) waiting for accounts to purchase"),
                                ("purchased", "developer", "purchased service(s) waiting for the deployment team")):
            G_ = "otm_crm_project_management.group_otm_"
            if not (user.has_group(G_ + who) or (who == "accountant" and user.has_group(G_ + "admin"))):
                continue
            n = safe(lambda: SR.search_count([("state", "=", state)]), 0)
            if n:
                notes.append({"level": "amber", "text": "%d %s" % (n, txt), "link": "/service-requests"})
        n_tk = safe(lambda: env["otm.support.ticket"].search_count([("needs_reply", "=", True)]), 0)
        if n_tk:
            notes.append({"level": "amber", "text": "%d support ticket(s) waiting for your reply" % n_tk, "link": "/support"})
        for sv in safe(lambda: env["otm.project.service"].search(
                [("closed", "=", False), ("state", "in", ("expiring", "expired"))], order="expiry_date", limit=6), env["otm.project.service"]):
            left = sv.days_left
            txt = "%s (%s) expired %d day(s) ago" % (sv.name, sv.project_id.name, -left) if left < 0 else \
                "%s (%s) expires in %d day(s)" % (sv.name, sv.project_id.name, left)
            notes.append({"level": "red" if left <= 3 else "amber", "text": txt + (" - renewal %s" % sv.renewal_amount if sv.renewal_amount else ""),
                          "link": "/projects/%d" % sv.project_id.id})
        if is_mgr:
            for p in safe(lambda: env["otm.project"].search([("stage_code", "=", "awaiting_advance")], limit=3), env["otm.project"]):
                notes.append({"level": "amber", "text": "%s is waiting for the advance payment" % p.name, "link": "/projects/%d" % p.id})
        return {"followups": followups, "tasks": tasks, "notifications": notes}
