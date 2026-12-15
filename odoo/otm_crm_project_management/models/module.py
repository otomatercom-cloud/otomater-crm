from odoo import _, api, fields, models
from odoo.exceptions import UserError, ValidationError

MODULE_STATUS = [("not_started", "Not Started"), ("requirement", "Requirement Analysis"),
                 ("development", "Development"), ("testing", "Testing"),
                 ("completed", "Completed"), ("approved", "Approved")]
TEST_STATUS = [("not_tested", "Not Tested"), ("in_testing", "In Testing"), ("passed", "Passed"), ("failed", "Failed")]
APPROVAL = [("pending", "Pending"), ("approved", "Approved"), ("rejected", "Rejected")]


class OtmProjectModule(models.Model):
    _name = "otm.project.module"
    _description = "Project Module"
    _inherit = ["mail.thread"]
    _order = "project_id, sequence, id"

    name = fields.Char(string="Module Name", required=True, tracking=True)
    sequence = fields.Integer(default=10)
    project_id = fields.Many2one("otm.project", required=True, ondelete="cascade", index=True)
    category_id = fields.Many2one("otm.module.category", string="Category")
    description = fields.Text()
    developer_id = fields.Many2one("res.users", string="Assigned Developer", tracking=True)
    start_date = fields.Date()
    expected_end_date = fields.Date(string="Expected Completion Date")
    actual_end_date = fields.Date(string="Actual Completion Date", readonly=True)
    status = fields.Selection(MODULE_STATUS, string="Module Status", default="not_started", tracking=True, index=True)
    manual_progress = fields.Float(string="Manual Progress %", help="Used when no tasks are linked to the module.")
    progress = fields.Float(string="Progress %", compute="_compute_progress", store=True)
    estimated_hours = fields.Float(compute="_compute_hours", store=True)
    actual_hours = fields.Float(compute="_compute_hours", store=True)
    testing_status = fields.Selection(TEST_STATUS, default="not_tested", tracking=True)
    approval_status = fields.Selection(APPROVAL, default="pending", tracking=True)
    task_ids = fields.One2many("otm.project.task", "module_id", string="Linked Tasks")
    task_count = fields.Integer(compute="_compute_task_count")
    company_id = fields.Many2one(related="project_id.company_id", store=True)

    @api.depends("task_ids.progress", "task_ids.status", "task_ids.weight", "manual_progress")
    def _compute_progress(self):
        for m in self:
            total = sum(m.task_ids.mapped("weight"))
            if m.task_ids and total > 0:
                m.progress = round(sum(t.weight * (100.0 if t.status == "done" else t.progress)
                                       for t in m.task_ids) / total, 2)
            else:
                m.progress = m.manual_progress

    @api.depends("task_ids.estimated_hours", "task_ids.actual_hours")
    def _compute_hours(self):
        for m in self:
            m.estimated_hours = sum(m.task_ids.mapped("estimated_hours"))
            m.actual_hours = sum(m.task_ids.mapped("actual_hours"))

    def _compute_task_count(self):
        for m in self:
            m.task_count = len(m.task_ids)

    @api.constrains("manual_progress")
    def _check_progress(self):
        for m in self:
            if not 0 <= m.manual_progress <= 100:
                raise ValidationError(_("Progress must be between 0 and 100."))

    def write(self, vals):
        if "status" in vals:
            for m in self:
                if vals["status"] in ("development", "testing", "completed", "approved") and \
                        not m.project_id.is_development_eligible():
                    raise UserError(_("Module work cannot start until the advance payment is received."))
                if vals["status"] == "approved" and (m.status != "completed" and not self.env.context.get("otm_chain")):
                    raise UserError(_("Only a Completed module can be Approved."))
                if vals["status"] in ("completed", "approved"):
                    open_t = m.task_ids.filtered(lambda t: t.status != "done")
                    if open_t:
                        raise UserError(_("Module '%s' still has open tasks.", m.name))
            if vals["status"] in ("completed", "approved"):
                vals.setdefault("actual_end_date", fields.Date.context_today(self))
            if vals["status"] == "approved":
                vals["approval_status"] = "approved"
        return super().write(vals)

    def action_set_status(self, status):
        if status not in dict(MODULE_STATUS):
            raise UserError(_("Invalid module status."))
        self.write({"status": status})
        return True

    def action_approve(self):
        if not (self.env.user.has_group("otm_crm_project_management.group_otm_project_manager")
                or self.env.user.has_group("otm_crm_project_management.group_otm_admin")):
            raise UserError(_("Only a Project Manager can approve a module."))
        for m in self:
            if m.testing_status != "passed":
                raise UserError(_("Module '%s' must pass testing before approval.", m.name))
            m.write({"status": "approved"})
        return True
