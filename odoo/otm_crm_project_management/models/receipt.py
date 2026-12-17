import base64

from odoo import _, fields, models

from . import api as core_api

core_api.CALLS.setdefault("otm.payment.transaction", set()).add("get_receipt_pdf_base64")
core_api.CALLS.setdefault("otm.service.collection", set()).add("get_receipt_pdf_base64")


class OtmReceiptMixin(models.AbstractModel):
    """Numbered payment receipt (PDF) for money received from a customer."""
    _name = "otm.receipt.mixin"
    _description = "Payment receipt helper"

    receipt_no = fields.Char(string="Receipt No", copy=False, readonly=True, index=True)

    _receipt_report = ""

    def _receipt_ensure_no(self):
        Seq = self.env["ir.sequence"].sudo()
        for r in self.sudo():
            if not r.receipt_no:
                r.receipt_no = Seq.next_by_code("otm.payment.receipt") or "RCT/%s" % r.id

    def _receipt_info(self):
        raise NotImplementedError

    def get_receipt_pdf_base64(self):
        self.ensure_one()
        self.check_access("read")
        self._receipt_ensure_no()
        pdf, _t = self.env["ir.actions.report"].sudo()._render_qweb_pdf(self._receipt_report, self.ids)
        return {"filename": "%s.pdf" % (self.sudo().receipt_no or "Receipt").replace("/", "-"),
                "data": base64.b64encode(pdf).decode()}


class OtmPaymentTransactionReceipt(models.Model):
    _name = "otm.payment.transaction"
    _inherit = ["otm.payment.transaction", "otm.receipt.mixin"]
    _receipt_report = "otm_crm_project_management.action_report_receipt_payment"

    def _receipt_info(self):
        self.ensure_one()
        t, m, p = self.sudo(), self.sudo().milestone_id, self.sudo().project_id
        inv = m._fields.get("invoice_id") and m.invoice_id
        return {
            "kind": _("Project payment"), "customer": p.partner_id, "project": "%s - %s" % (p.reference, p.name),
            "against": "%s (%g%%)" % (m.name, m.percentage) + ("  |  Invoice %s" % inv.name if inv and inv.name else ""),
            "currency": t.currency_id, "amount": t.amount, "date": t.date, "method": dict(t._fields["method"].selection).get(t.method),
            "reference": t.reference, "user": t.user_id.name,
            "rows": [(_("This milestone"), m.expected_amount), (_("Received so far"), m.paid_amount),
                     (_("Milestone balance"), m.pending_amount), (_("Total project value"), p.project_value),
                     (_("Project balance"), p.amount_pending)],
        }


class OtmServiceCollectionReceipt(models.Model):
    _name = "otm.service.collection"
    _inherit = ["otm.service.collection", "otm.receipt.mixin"]
    _receipt_report = "otm_crm_project_management.action_report_receipt_service"

    def _receipt_info(self):
        self.ensure_one()
        c, r = self.sudo(), self.sudo().request_id
        p = r.project_id
        return {
            "kind": _("Service charge"), "customer": p.partner_id, "project": "%s - %s" % (p.reference, p.name),
            "against": "%s - %s" % (r.reference, r.name),
            "currency": c.currency_id, "amount": c.amount, "date": c.date, "method": dict(c._fields["method"].selection).get(c.method),
            "reference": c.reference, "user": c.user_id.name,
            "rows": [(_("Service charge"), r.customer_charge), (_("Collected so far"), r.customer_paid),
                     (_("Balance to collect"), r.customer_balance)],
        }
