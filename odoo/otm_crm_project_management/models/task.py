from odoo import _, api, fields, models
from odoo.exceptions import UserError, ValidationError

from .project import PRIORITY

TASK_STATUS = [("todo", "To Do"), ("in_progress", "In Progress"), ("review", "Under Review"),
               ("done", "Completed"), ("blocked", "Blocked")]


class OtmProjectTask(models.Model):
    _name = "otm.project.task"
    _description = "Project Task"
    _inherit = ["mail.thread", "mail.activity.mixin"]
    _order = "priority desc, deadline, id"

    reference = fields.Char(string="Task Reference", default="New", copy=False, readonly=True, index=True)
    name = fields.Char(string="Task Name", required=True, tracking=True)
    description = fields.Text()
    project_id = fields.Many2one("otm.project", required=True, ondelete="cascade", index=True, tracking=True)
    module_id = fields.Many2one("otm.project.module", string="Project Module", index=True,
                                domain="[('project_id', '=', project_id)]")
    user_id = fields.Many2one("res.users", string="Assigned Employee", tracking=True, index=True)
    department_id = fields.Many2one("otm.department", string="Department")
    start_date = fields.Date()
    deadline = fields.Date(tracking=True, index=True)
    priority = fields.Selection(PRIORITY, default="1")
    estimated_hours = fields.Float()
    actual_hours = fields.Float()
    status = fields.Selection(TASK_STATUS, string="Task Status", default="todo", tracking=True, index=True,
                              group_expand="_read_group_status")
    progress = fields.Float(string="Progress %")
    weight = fields.Float(default=1.0, help="Weight used in the project completion percentage.")
    dependency_ids = fields.Many2many("otm.project.task", "otm_task_dependency_rel", "task_id", "depends_on_id",
                                      string="Depends On", domain="[('project_id', '=', project_id)]")
    is_late = fields.Boolean(compute="_compute_late", search="_search_late")
    company_id = fields.Many2one(related="project_id.company_id", store=True)

    @api.model
    def _read_group_status(self, values, domain):
        return [k for k, _v in TASK_STATUS]

    def _compute_late(self):
        today = fields.Date.context_today(self)
        for t in self:
            t.is_late = bool(t.deadline and t.deadline < today and t.status != "done")

    def _search_late(self, operator, value):
        today = fields.Date.context_today(self)
        dom = [("deadline", "<", today), ("status", "!=", "done")]
        return dom if (operator == "=" and value) or (operator == "!=" and not value) else ["!"] + dom

    @api.constrains("progress", "weight", "estimated_hours", "actual_hours")
    def _check_numbers(self):
        for t in self:
            if not 0 <= t.progress <= 100:
                raise ValidationError(_("Progress must be between 0 and 100."))
            if t.weight <= 0 or t.estimated_hours < 0 or t.actual_hours < 0:
                raise ValidationError(_("Weight must be positive and hours cannot be negative."))

    @api.constrains("start_date", "deadline")
    def _check_dates(self):
        for t in self:
            if t.start_date and t.deadline and t.deadline < t.start_date:
                raise ValidationError(_("Deadline cannot be before the start date."))

    @api.constrains("dependency_ids")
    def _check_no_cycle(self):
        for t in self:
            seen, stack = set(), list(t.dependency_ids)
            while stack:
                d = stack.pop()
                if d == t:
                    raise ValidationError(_("A task cannot depend on itself (circular dependency)."))
                if d.id not in seen:
                    seen.add(d.id)
                    stack.extend(d.dependency_ids)

    @api.constrains("module_id", "project_id")
    def _check_module_project(self):
        for t in self:
            if t.module_id and t.module_id.project_id != t.project_id:
                raise ValidationError(_("The module must belong to the same project as the task."))

    @api.model_create_multi
    def create(self, vals_list):
        for vals in vals_list:
            if not vals.get("reference") or vals["reference"] == "New":
                vals["reference"] = self.env["ir.sequence"].next_by_code("otm.project.task") or "New"
        tasks = super().create(vals_list)
        for t in tasks:
            if t.project_id.stage_code == "cancelled":
                raise UserError(_("Cannot add tasks to a cancelled project."))
        return tasks

    def _check_can_work(self, new_status):
        for t in self:
            if new_status in ("in_progress", "review", "done"):
                if not t.project_id.is_development_eligible():
                    raise UserError(_("Work cannot start on '%s' until the required advance payment is received.",
                                      t.project_id.name))
                pending = t.dependency_ids.filtered(lambda d: d.status != "done")
                if pending:
                    raise UserError(_("Task '%(t)s' is waiting for: %(d)s", t=t.name,
                                      d=", ".join(pending.mapped("name"))))

    def write(self, vals):
        if "status" in vals:
            self._check_can_work(vals["status"])
            if vals["status"] == "done":
                vals["progress"] = 100.0
        if vals.get("progress") == 100.0 and "status" not in vals:
            self.filtered(lambda t: t.status == "todo")._check_can_work("in_progress")
        return super().write(vals)

    def action_set_status(self, status):
        if status not in dict(TASK_STATUS):
            raise UserError(_("Invalid task status."))
        self.write({"status": status})
        return True
