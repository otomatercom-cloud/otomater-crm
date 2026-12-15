from odoo import fields, models


class OtmLeadLostWizard(models.TransientModel):
    _name = "otm.lead.lost.wizard"
    _description = "Mark Lead Lost"

    lead_id = fields.Many2one("otm.lead", required=True)
    reason_id = fields.Many2one("otm.lost.reason", string="Lost Reason", required=True)
    note = fields.Text()

    def action_confirm(self):
        self.lead_id.action_mark_lost(self.reason_id.id, self.note)
        return {"type": "ir.actions.act_window_close"}
