from odoo import _, api, fields, models
from odoo.exceptions import UserError


class OtmQuotationConvertWizard(models.TransientModel):
    _name = "otm.quotation.convert.wizard"
    _description = "Convert Accepted Quotation to Project"

    quotation_id = fields.Many2one("otm.quotation", required=True)
    project_name = fields.Char(required=True)
    payment_template_id = fields.Many2one("otm.payment.template", string="Payment Template", required=True)
    manager_id = fields.Many2one("res.users", string="Project Manager")
    developer_ids = fields.Many2many("res.users", string="Development Team")
    start_date = fields.Date()
    expected_end_date = fields.Date()
    priority = fields.Selection([("0", "Low"), ("1", "Normal"), ("2", "High"), ("3", "Urgent")], default="1")
    first_due_date = fields.Date(string="Advance Due Date")

    @api.onchange("quotation_id")
    def _onchange_quotation(self):
        q = self.quotation_id
        if q:
            self.project_name = "%s - %s" % (q.customer_company or q.customer_name or q.lead_id.name,
                                             ", ".join(q.line_ids.mapped("product_id.name")))

    def action_convert(self):
        self.ensure_one()
        q = self.quotation_id
        if q.state != "accepted":
            raise UserError(_("Only an accepted quotation can be converted to a project."))
        if q.project_id:
            raise UserError(_("This quotation is already converted to project %s.", q.project_id.reference))
        if not self.payment_template_id.line_ids:
            raise UserError(_("The selected payment template has no milestones."))
        lead = q.lead_id
        partner = lead._ensure_partner()
        today = fields.Date.context_today(self)
        project = self.env["otm.project"].create({
            "name": self.project_name, "lead_id": lead.id, "quotation_id": q.id, "partner_id": partner.id,
            "product_ids": [(6, 0, q.line_ids.mapped("product_id").ids)], "project_value": q.total,
            "payment_template_id": self.payment_template_id.id,
            "manager_id": self.manager_id.id, "developer_ids": [(6, 0, self.developer_ids.ids)],
            "start_date": self.start_date, "expected_end_date": self.expected_end_date,
            "priority": self.priority, "company_id": q.company_id.id,
            "milestone_ids": [(0, 0, {
                "name": l.name, "percentage": l.percentage, "kind": l.kind, "gate_stage": l.gate_stage,
                "sequence": l.sequence,
                "due_date": self.first_due_date if (l.kind == "advance" and self.first_due_date)
                else fields.Date.add(today, days=l.due_days) if l.due_days else False,
            }) for l in self.payment_template_id.line_ids],
        })
        q.project_id = project
        lead.sudo().write({"project_id": project.id})
        project.message_post(body=_("Project created from accepted quotation %s.", q.name))
        return {"type": "ir.actions.act_window", "res_model": "otm.project", "res_id": project.id,
                "view_mode": "form", "target": "current"}

    @api.model
    def api_convert(self, vals):
        wiz = self.create(vals)
        res = wiz.action_convert()
        return {"id": res["res_id"]}
