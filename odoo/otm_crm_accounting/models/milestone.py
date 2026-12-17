from odoo import _, fields, models
from odoo.exceptions import AccessError, UserError
from odoo.addons.otm_crm_project_management.models import api as core_api

G = "otm_crm_project_management.group_otm_"
core_api.CALLS.setdefault("otm.payment.milestone", set()).update(
    {"action_create_invoice", "action_sync_accounting", "get_invoice_pdf_base64", "action_cancel_invoice"})


class OtmPaymentMilestone(models.Model):
    _inherit = "otm.payment.milestone"

    invoice_id = fields.Many2one("account.move", string="Invoice", readonly=True, copy=False, index=True,
                                 ondelete="set null")
    invoice_state = fields.Selection(related="invoice_id.state", string="Invoice State")
    invoice_payment_state = fields.Selection(related="invoice_id.payment_state", string="Invoice Payment State")
    invoice_total = fields.Monetary(related="invoice_id.amount_total", currency_field="currency_id")
    invoice_residual = fields.Monetary(related="invoice_id.amount_residual", currency_field="currency_id")
    invoice_due_date = fields.Date(related="invoice_id.invoice_date_due", string="Invoice Due")

    # ------------------------------------------------------------ helpers
    def _check_fin(self):
        if not self.env.su and not self.env.user.has_group(G + "accountant"):
            raise AccessError(_("Only the Accountant or Administrator can work with invoices."))

    def _acc_tax(self, pct, company):
        if not pct:
            return self.env["account.tax"]
        Tax = self.env["account.tax"].sudo()
        dom = [("type_tax_use", "=", "sale"), ("amount_type", "=", "percent"), ("amount", "=", pct),
               ("company_id", "=", company.id), ("price_include_override", "!=", "tax_included")]
        tax = Tax.search(dom, limit=1)
        if not tax:
            tax = Tax.create({"name": "GST %s%%" % ("%g" % pct), "amount": pct, "amount_type": "percent",
                              "type_tax_use": "sale", "company_id": company.id})
        return tax

    # -------------------------------------------------------- invoicing
    def action_create_invoice(self):
        self._check_fin()
        self.ensure_one()
        m = self.sudo()  # accountants may not see the sales quotation; access is gated by _check_fin
        p = m.project_id
        if m.invoice_id and m.invoice_id.state != "cancel":
            raise UserError(_("'%s' already has invoice %s.", m.name, m.invoice_id.name))
        q = p.quotation_id
        if not q or not q.line_ids:
            raise UserError(_("The project has no accepted quotation lines to invoice."))
        if not p.partner_id:
            raise UserError(_("The project has no customer."))
        company = p.company_id
        Move = self.env["account.move"].sudo().with_company(company)
        journal = self.env["account.journal"].sudo().search(
            [("type", "=", "sale"), ("company_id", "=", company.id)], limit=1)
        if not journal:
            raise UserError(_("No Sales journal found for %s. Install a chart of accounts in Accounting first.", company.name))
        today = fields.Date.context_today(self)
        ratio = m.percentage / 100.0
        lines = []
        for l in q.line_ids:
            name = "%s - %s (%g%%)" % (l.product_id.name, m.name, m.percentage)
            if l.scope:
                name += "\n" + l.scope
            lines.append((0, 0, {
                "name": name, "quantity": l.quantity,
                "price_unit": l.unit_price * (1 - (l.discount or 0.0) / 100.0) * ratio, "discount": 0.0,
                "tax_ids": [(6, 0, self._acc_tax(l.tax_pct, company).ids)]}))
        inv = Move.create({
            "move_type": "out_invoice", "partner_id": p.partner_id.id, "journal_id": journal.id,
            "invoice_date": today, "invoice_date_due": m.due_date or today, "company_id": company.id,
            "ref": "%s / %s" % (q.name, m.name), "invoice_origin": p.reference, "invoice_line_ids": lines})
        diff = m.currency_id.round(m.expected_amount - inv.amount_total)
        last = inv.invoice_line_ids[-1:]
        if diff and last and abs(diff) <= 1.0 and last.quantity:
            rate = 1 + sum(last.tax_ids.mapped("amount")) / 100.0
            last.price_unit += diff / (last.quantity * (1 - last.discount / 100.0) * rate)
        if self.env["ir.config_parameter"].sudo().get_param("otm_crm_acc.auto_post", "1") != "0":
            inv.action_post()
        m.write({"invoice_id": inv.id})
        p.message_post(body=_("Invoice %(i)s created for milestone %(m)s (%(a)s).", i=inv.name or _("draft"),
                              m=m.name, a=inv.amount_total))
        return {"id": inv.id, "name": inv.name or "", "total": inv.amount_total}

    def action_cancel_invoice(self):
        """Cancel the milestone's invoice in Accounting and detach it, so the milestone can be re-invoiced
        and the payment plan edited. Posted invoices are cancelled (kept for audit), never deleted, to keep the
        invoice number sequence intact."""
        self._check_fin()
        self.ensure_one()
        m = self.sudo()
        inv = m.invoice_id
        if not inv:
            raise UserError(_("'%s' has no invoice.", m.name))
        if inv.state == "posted" and (inv.payment_state in ("paid", "in_payment", "partial")
                                      or not inv.currency_id.is_zero(inv.amount_total - inv.amount_residual)):
            raise UserError(_("Invoice %s already has payments. Unreconcile / delete those payments first.", inv.name))
        if m.transaction_ids:
            raise UserError(_("'%s' has recorded payments. Delete the payment records first (Administrator).", m.name))
        name = inv.name
        if inv.state == "posted":
            inv.button_draft()
        if inv.state == "draft":
            inv.button_cancel()
        m.invoice_id = False
        m.message_post(body=_("Invoice %(n)s cancelled by %(u)s and detached from this milestone.",
                              n=name, u=self.env.user.name))
        return True

    def get_invoice_pdf_base64(self):
        import base64
        self.ensure_one()
        inv = self.invoice_id.sudo()
        if not inv:
            raise UserError(_("No invoice for this milestone yet."))
        pdf, _fmt = self.env["ir.actions.report"].sudo()._render_qweb_pdf("account.account_invoices", inv.ids)
        return {"filename": "%s.pdf" % (inv.name or "Invoice").replace("/", "-"),
                "data": base64.b64encode(pdf).decode()}

    # ------------------------------------------------------ accounting sync
    def action_sync_accounting(self):
        self.sudo()._sync_from_invoice()
        return True

    def _sync_from_invoice(self):
        """Mirror payments registered in Accounting against the milestone invoice into CRM payment transactions."""
        Tx = self.env["otm.payment.transaction"].sudo().with_context(otm_from_accounting=True)
        for m in self:
            inv = m.invoice_id
            if not inv or inv.state != "posted":
                continue
            recv = inv.line_ids.filtered(lambda l: l.account_id.account_type == "asset_receivable")
            amounts = {}
            for pr in recv.matched_credit_ids:
                pay = pr.credit_move_id.payment_id
                if pay:
                    amounts[pay] = amounts.get(pay, 0.0) + pr.amount
            linked = m.transaction_ids.filtered("account_payment_id")
            for t in linked.filtered(lambda t: t.account_payment_id not in amounts):
                t.unlink()
            known = m.transaction_ids.mapped("account_payment_id")
            for pay, amt in amounts.items():
                if pay in known:
                    continue
                m.invalidate_recordset(["transaction_ids", "paid_amount", "pending_amount"])
                amt = min(amt, m.pending_amount)
                if m.currency_id.compare_amounts(amt, 0.0) <= 0:
                    continue
                Tx.create({
                    "milestone_id": m.id, "amount": amt, "date": pay.date,
                    "method": "cash" if pay.journal_id.type == "cash" else "bank",
                    "reference": pay.memo or pay.name,
                    "notes": _("Received in Accounting (%s)", pay.name), "account_payment_id": pay.id})

    def _cron_sync_accounting(self):
        self.search([("invoice_id.state", "=", "posted")])._sync_from_invoice()
