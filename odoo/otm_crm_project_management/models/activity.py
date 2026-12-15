from odoo import _, api, fields, models
from odoo.exceptions import UserError

from .lead import ACTIVITY_KINDS


class OtmLeadActivity(models.Model):
    _name = "otm.lead.activity"
    _description = "Lead Activity"
    _order = "date desc, id desc"

    lead_id = fields.Many2one("otm.lead", required=True, ondelete="cascade", index=True)
    kind = fields.Selection(ACTIVITY_KINDS, string="Type", default="note", required=True)
    summary = fields.Char(required=True)
    details = fields.Text()
    date = fields.Datetime(default=fields.Datetime.now)
    followup_date = fields.Date(string="Next Follow-up Date")
    user_id = fields.Many2one("res.users", string="By", default=lambda s: s.env.user)

    @api.model_create_multi
    def create(self, vals_list):
        recs = super().create(vals_list)
        for rec in recs:
            if rec.followup_date:
                rec.lead_id.next_followup_date = rec.followup_date
                rec.lead_id.activity_schedule(
                    "mail.mail_activity_data_todo", date_deadline=rec.followup_date,
                    summary=_("Follow-up: %s", rec.summary), user_id=rec.lead_id.user_id.id or self.env.uid)
        return recs

    def unlink(self):
        if not self.env.su and not self.env.user.has_group("otm_crm_project_management.group_otm_sales_manager"):
            raise UserError(_("Only a Sales Manager can delete lead history."))
        return super().unlink()
