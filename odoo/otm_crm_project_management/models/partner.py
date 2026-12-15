from odoo import fields, models


class ResPartner(models.Model):
    _inherit = "res.partner"

    otm_lead_ids = fields.One2many("otm.lead", "partner_id", string="Otomater Leads")
    otm_project_ids = fields.One2many("otm.project", "partner_id", string="Otomater Projects")


class ResConfigSettings(models.TransientModel):
    _inherit = "res.config.settings"

    otm_hourly_cost = fields.Float(string="Internal Hourly Cost", config_parameter="otm_crm_pm.hourly_cost")
    otm_wa_token = fields.Char(string="WhatsApp Token", config_parameter="otm_crm_pm.wa_token")
    otm_wa_phone_id = fields.Char(string="WhatsApp Phone ID", config_parameter="otm_crm_pm.wa_phone_id")
