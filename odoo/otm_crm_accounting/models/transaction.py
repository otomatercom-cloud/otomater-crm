from odoo import _, api, fields, models
from odoo.exceptions import UserError


class OtmPaymentTransaction(models.Model):
    _inherit = "otm.payment.transaction"

    account_payment_id = fields.Many2one("account.payment", string="Accounting Payment", readonly=True, copy=False,
                                         ondelete="set null")

    @api.model_create_multi
    def create(self, vals_list):
        recs = super().create(vals_list)
        if not self.env.context.get("otm_from_accounting"):
            for t in recs:
                t._post_accounting_payment()
        return recs

    def _acc_journal(self, company):
        Journal, ICP = self.env["account.journal"].sudo(), self.env["ir.config_parameter"].sudo()
        kind = "cash" if self.method == "cash" else "bank"
        jid = int(ICP.get_param("otm_crm_acc.%s_journal_id" % kind, 0) or 0)
        journal = Journal.browse(jid).exists() if jid else Journal
        journal = journal or Journal.search([("type", "=", kind), ("company_id", "=", company.id)], limit=1)
        return journal or Journal.search([("type", "in", ("bank", "cash")), ("company_id", "=", company.id)], limit=1)

    def _post_accounting_payment(self):
        self.ensure_one()
        inv = self.milestone_id.invoice_id.sudo()
        if not inv or inv.state != "posted" or inv.currency_id.is_zero(inv.amount_residual):
            return False
        journal = self._acc_journal(inv.company_id)
        if not journal:
            raise UserError(_("No Bank/Cash journal found in Accounting for %s.", inv.company_id.name))
        wiz = self.env["account.payment.register"].sudo().with_company(inv.company_id).with_context(
            active_model="account.move", active_ids=inv.ids, otm_from_accounting=True).create({
                "amount": min(self.amount, inv.amount_residual), "payment_date": self.date,
                "journal_id": journal.id, "communication": self.reference or self.milestone_id.name})
        payments = wiz._create_payments()
        self.sudo().write({"account_payment_id": payments[:1].id})
        return True
