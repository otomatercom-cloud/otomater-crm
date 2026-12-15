from odoo import api, models


class AccountPartialReconcile(models.Model):
    _inherit = "account.partial.reconcile"

    def _otm_milestones(self):
        moves = (self.debit_move_id | self.credit_move_id).move_id
        return self.env["otm.payment.milestone"].sudo().search([("invoice_id", "in", moves.ids)])

    @api.model_create_multi
    def create(self, vals_list):
        recs = super().create(vals_list)
        if not self.env.context.get("otm_from_accounting"):
            # payments registered from the CRM link themselves after posting; only mirror accounting-side payments
            recs._otm_milestones().filtered(lambda m: True).with_context(otm_from_accounting=True)._sync_from_invoice()
        return recs

    def unlink(self):
        miles = self._otm_milestones()
        res = super().unlink()
        miles._sync_from_invoice()
        return res
