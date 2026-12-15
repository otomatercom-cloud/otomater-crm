from odoo import fields, models

from ..models.config import PROJECT_CODES


class OtmStageOverrideWizard(models.TransientModel):
    _name = "otm.stage.override.wizard"
    _description = "Project Stage Override"

    project_id = fields.Many2one("otm.project", required=True)
    target_code = fields.Selection(PROJECT_CODES, string="Move To", required=True)
    reason = fields.Text(required=True)

    def action_confirm(self):
        self.project_id.action_override_stage(self.target_code, self.reason)
        return {"type": "ir.actions.act_window_close"}
