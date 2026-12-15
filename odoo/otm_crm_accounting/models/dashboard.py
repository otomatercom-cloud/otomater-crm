from collections import OrderedDict

from odoo import api, fields, models


class OtmDashboard(models.AbstractModel):
    _inherit = "otm.dashboard"

    @api.model
    def get_data(self, filters=None):
        res = super().get_data(filters)
        _ld, _qd, pd, _td = self._domains(filters)
        projects = self.env["otm.project"].search(pd)
        miles = self.env["otm.payment.milestone"].sudo().search([("project_id", "in", projects.ids)])
        invs = miles.mapped("invoice_id").filtered(lambda i: i.state == "posted")
        today = fields.Date.context_today(self)
        invoiced = sum(invs.mapped("amount_total"))
        outstanding = sum(invs.mapped("amount_residual"))
        overdue_invs = invs.filtered(lambda i: i.amount_residual > 0 and i.invoice_date_due and i.invoice_date_due < today)
        status = OrderedDict([("Paid", 0), ("Partially Paid", 0), ("Unpaid", 0), ("Overdue", 0)])
        monthly = OrderedDict()
        for i in invs.sorted("invoice_date"):
            if i in overdue_invs:
                status["Overdue"] += 1
            elif i.payment_state in ("paid", "in_payment"):
                status["Paid"] += 1
            elif i.payment_state == "partial":
                status["Partially Paid"] += 1
            else:
                status["Unpaid"] += 1
            key = i.invoice_date.strftime("%b %Y") if i.invoice_date else "-"
            row = monthly.setdefault(key, {"label": key, "invoiced": 0.0, "received": 0.0})
            row["invoiced"] += i.amount_total
            row["received"] += i.amount_total - i.amount_residual
        res["kpis"].update({
            "accounting": True, "acc_invoice_count": len(invs), "acc_invoiced": invoiced,
            "acc_received": invoiced - outstanding, "acc_outstanding": outstanding,
            "acc_overdue": sum(overdue_invs.mapped("amount_residual")),
            "acc_unbilled": max(sum(projects.mapped("project_value")) - invoiced, 0.0),
        })
        res["charts"]["invoice_status"] = [{"label": k, "value": v} for k, v in status.items() if v]
        res["charts"]["invoiced_vs_received"] = list(monthly.values())
        return res

    @api.model
    def get_my_work(self):
        res = super().get_my_work()
        user = self.env.user
        if user.has_group("otm_crm_project_management.group_otm_accountant"):
            today = fields.Date.context_today(self)
            for m in self.env["otm.payment.milestone"].sudo().search(
                    [("invoice_id.state", "=", "posted"), ("invoice_id.payment_state", "in", ("not_paid", "partial")),
                     ("invoice_id.invoice_date_due", "<", today)], limit=5):
                res["notifications"].append({
                    "level": "red", "text": "Invoice %s overdue (%s)" % (m.invoice_id.name, m.project_id.name),
                    "link": "/projects/%d" % m.project_id.id})
            n = self.env["otm.payment.milestone"].sudo().search_count(
                [("invoice_id", "=", False), ("percentage", ">", 0), ("project_id.stage_code", "!=", "completed")])
            if n:
                res["notifications"].append({"level": "amber", "text": "%d milestone(s) not invoiced yet" % n, "link": "/payments"})
        return res
