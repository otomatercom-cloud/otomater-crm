from odoo import _, api, fields, models
from odoo.exceptions import AccessError, UserError, ValidationError

from .config import GATE_CODES, PROJECT_CODES, PROJECT_FLOW

PRIORITY = [("0", "Low"), ("1", "Normal"), ("2", "High"), ("3", "Urgent")]


class OtmProject(models.Model):
    _name = "otm.project"
    _description = "Software Project"
    _inherit = ["mail.thread", "mail.activity.mixin"]
    _order = "id desc"

    name = fields.Char(string="Project Name", required=True, tracking=True)
    reference = fields.Char(string="Project Reference", default="New", copy=False, readonly=True, index=True)
    lead_id = fields.Many2one("otm.lead", string="Original Lead", required=True, readonly=True, index=True)
    quotation_id = fields.Many2one("otm.quotation", string="Accepted Quotation", required=True, readonly=True)
    partner_id = fields.Many2one("res.partner", string="Customer", required=True, tracking=True)
    product_ids = fields.Many2many("otm.product", string="Selected Products")
    company_id = fields.Many2one("res.company", default=lambda s: s.env.company, index=True)
    currency_id = fields.Many2one("res.currency", related="company_id.currency_id")
    project_value = fields.Monetary(string="Project Value", readonly=True, currency_field="currency_id",
                                    help="Taken from the accepted quotation grand total.")
    payment_template_id = fields.Many2one("otm.payment.template", string="Payment Template", readonly=True)
    manager_id = fields.Many2one("res.users", string="Project Manager", tracking=True, index=True)
    developer_ids = fields.Many2many("res.users", string="Development Team")
    start_date = fields.Date(tracking=True)
    expected_end_date = fields.Date(string="Expected Completion Date", tracking=True)
    priority = fields.Selection(PRIORITY, default="1", tracking=True)
    stage_id = fields.Many2one("otm.project.stage", string="Project Status", tracking=True, index=True,
                               group_expand="_read_group_stage_ids", copy=False)
    stage_code = fields.Selection(related="stage_id.code", store=True, string="Stage Code Value")
    milestone_ids = fields.One2many("otm.payment.milestone", "project_id", string="Payment Milestones")
    task_ids = fields.One2many("otm.project.task", "project_id", string="Tasks")
    module_ids = fields.One2many("otm.project.module", "project_id", string="Project Modules")
    expense_ids = fields.One2many("otm.project.expense", "project_id", string="External Purchases")
    activity_log_ids = fields.One2many("otm.project.activity", "project_id", string="Audit Trail")

    total_cost = fields.Monetary(string="Total Project Cost", related="project_value", store=True)
    amount_received = fields.Monetary(string="Total Amount Received", compute="_compute_payments", store=True,
                                      currency_field="currency_id")
    amount_pending = fields.Monetary(string="Pending Amount", compute="_compute_payments", store=True,
                                     currency_field="currency_id")
    progress = fields.Float(string="Completion %", compute="_compute_progress", store=True)
    task_count = fields.Integer(compute="_compute_counts")
    request_ids = fields.One2many("otm.service.request", "project_id")
    service_due = fields.Monetary(compute="_compute_service_due", currency_field="currency_id", string="Service charges to collect")
    bug_ids = fields.One2many("otm.project.bug", "project_id")
    qc_approved_by = fields.Many2one("res.users", readonly=True, copy=False)
    qc_approved_date = fields.Datetime(readonly=True, copy=False)
    qc_note = fields.Text(copy=False)
    bug_count = fields.Integer(compute="_compute_bugs")
    open_bug_count = fields.Integer(compute="_compute_bugs")
    module_count = fields.Integer(compute="_compute_counts")

    external_expense_total = fields.Monetary(compute="_compute_profit", store=True, currency_field="currency_id",
                                             string="External Expenses (approved)")
    external_expense_paid = fields.Monetary(compute="_compute_profit", store=True, currency_field="currency_id",
                                            string="External Expenses (paid)")
    internal_cost = fields.Monetary(compute="_compute_profit", store=True, currency_field="currency_id",
                                    string="Internal Development Cost")
    total_expense_cost = fields.Monetary(compute="_compute_profit", store=True, currency_field="currency_id",
                                         string="Total Cost (Expenses)")
    estimated_profit = fields.Monetary(compute="_compute_profit", store=True, currency_field="currency_id")
    actual_profit = fields.Monetary(compute="_compute_profit", store=True, currency_field="currency_id")

    # ------------------------------------------------------------- computes
    @api.model
    def _read_group_stage_ids(self, stages, domain):
        return stages.search([], order="sequence, id")

    @api.depends("milestone_ids.paid_amount", "milestone_ids.expected_amount", "project_value")
    def _compute_payments(self):
        for p in self:
            received = sum(p.milestone_ids.mapped("paid_amount"))
            p.amount_received = received
            p.amount_pending = max(p.project_value - received, 0.0)

    @api.depends("task_ids.weight", "task_ids.progress", "task_ids.status")
    def _compute_progress(self):
        for p in self:
            tasks = p.task_ids
            total_w = sum(tasks.mapped("weight"))
            if not tasks or total_w <= 0:
                p.progress = 0.0
                continue
            done = sum(t.weight * (100.0 if t.status == "done" else t.progress) for t in tasks)
            p.progress = round(done / total_w, 2)

    @api.depends("expense_ids.total_amount", "expense_ids.approval_status", "expense_ids.payment_status",
                 "task_ids.actual_hours", "project_value", "amount_received")
    def _compute_profit(self):
        hourly = float(self.env["ir.config_parameter"].sudo().get_param("otm_crm_pm.hourly_cost", 0) or 0)
        for p in self:
            approved = p.expense_ids.filtered(lambda e: e.approval_status == "approved")
            p.external_expense_total = sum(approved.mapped("total_amount"))
            p.external_expense_paid = sum(approved.filtered(lambda e: e.payment_status == "paid").mapped("total_amount"))
            p.internal_cost = hourly * sum(p.task_ids.mapped("actual_hours"))
            p.total_expense_cost = p.external_expense_total + p.internal_cost
            p.estimated_profit = p.project_value - p.total_expense_cost
            p.actual_profit = p.amount_received - p.external_expense_paid - p.internal_cost

    def _compute_counts(self):
        for p in self:
            p.task_count = len(p.task_ids)
            p.module_count = len(p.module_ids)

    @api.constrains("start_date", "expected_end_date")
    def _check_dates(self):
        for p in self:
            if p.start_date and p.expected_end_date and p.expected_end_date < p.start_date:
                raise ValidationError(_("Expected completion cannot be before the start date."))

    # ------------------------------------------------------------- creation
    @api.model
    def _get_stage(self, code):
        return self.env["otm.project.stage"].search([("code", "=", code)], limit=1)

    @api.model_create_multi
    def create(self, vals_list):
        for vals in vals_list:
            if not vals.get("reference") or vals["reference"] == "New":
                vals["reference"] = self.env["ir.sequence"].next_by_code("otm.project") or "New"
            if not vals.get("stage_id"):
                vals["stage_id"] = self._get_stage("awaiting_advance").id
        projects = super().create(vals_list)
        for p in projects:
            self.env["otm.project.activity"].sudo().create({
                "project_id": p.id, "kind": "stage", "to_stage": p.stage_id.name,
                "note": _("Project created from quotation %s", p.quotation_id.name)})
            ld = p.lead_id.sudo()
            if ld.referrer_id:
                self.env["otm.referral.commission"].sudo().create({
                    "referrer_id": ld.referrer_id.id, "lead_id": ld.id, "project_id": p.id,
                    "commission_type": ld.commission_type or "percent", "commission_value": ld.commission_value})
        return projects

    # ------------------------------------------------------------- gating
    @api.depends("request_ids.customer_balance", "request_ids.state")
    def _compute_service_due(self):
        for p in self:
            p.service_due = sum(p.request_ids.mapped("customer_balance"))

    @api.depends("bug_ids.state")
    def _compute_bugs(self):
        for p in self:
            p.bug_count = len(p.bug_ids)
            p.open_bug_count = len(p.bug_ids.filtered("is_open"))

    def _stage_index(self, code):
        return PROJECT_FLOW.index(code) if code in PROJECT_FLOW else -1

    def _blocking_milestones(self, target_code):
        """Milestones that must be fully paid before reaching target_code."""
        self.ensure_one()
        t = self._stage_index(target_code)
        if t < 0:
            return self.env["otm.payment.milestone"]
        return self.milestone_ids.filtered(
            lambda m: m.gate_stage and self._stage_index(m.gate_stage) <= t and m.payment_status != "paid")

    def _check_stage_gate(self, target_code):
        self.ensure_one()
        blocking = self._blocking_milestones(target_code)
        if blocking:
            raise UserError(_("Payment required before '%(stage)s': %(ms)s must be fully paid.",
                              stage=dict(PROJECT_CODES).get(target_code),
                              ms=", ".join("%s (pending %s)" % (m.name, m.pending_amount) for m in blocking)))
        if self._stage_index(target_code) > self._stage_index("qc_check"):
            open_bugs = self.bug_ids.filtered("is_open")
            if open_bugs:
                raise UserError(_("QC is not complete: %(n)s open bug(s) must be fixed and verified first (%(l)s).",
                                  n=len(open_bugs), l=", ".join(open_bugs[:5].mapped("reference"))))
        if target_code == "completed":
            open_tasks = self.task_ids.filtered(lambda t: t.status != "done")
            open_mods = self.module_ids.filtered(lambda m: m.status not in ("completed", "approved"))
            unpaid = self.milestone_ids.filtered(lambda m: m.payment_status != "paid")
            if not self.milestone_ids:
                raise UserError(_("Completion needs payment milestones to be configured."))
            open_req = self.request_ids.filtered("is_open")
            if open_req:
                raise UserError(_("%s deployment service request(s) are not finished yet.", len(open_req)))
            if self.service_due > 0.001:
                raise UserError(_("Service charges of %s are still to be collected from the customer.", self.service_due))
            if open_tasks or open_mods or unpaid:
                raise UserError(_("Completion conditions not met: %(t)s open task(s), %(m)s unfinished module(s), "
                                  "%(u)s unpaid milestone(s).", t=len(open_tasks), m=len(open_mods), u=len(unpaid)))

    def is_development_eligible(self):
        self.ensure_one()
        return not self._blocking_milestones("development") and self.stage_code not in ("cancelled",)

    def write(self, vals):
        if "stage_id" in vals:
            new = self.env["otm.project.stage"].browse(vals["stage_id"])
            override = self.env.context.get("otm_override_reason")
            for p in self:
                if new == p.stage_id:
                    continue
                if new.code not in ("on_hold", "cancelled") and not override:
                    p._check_stage_gate(new.code)
                if self.env.context.get("otm_stage_logged"):
                    continue
                self.env["otm.project.activity"].sudo().create({
                    "project_id": p.id, "kind": "override" if override else "stage",
                    "from_stage": p.stage_id.name, "to_stage": new.name,
                    "note": override or _("Stage changed"), "user_id": self.env.uid})
        return super().write(vals)

    def action_move_stage(self, code):
        self.ensure_one()
        stage = self._get_stage(code)
        if not stage:
            raise UserError(_("Unknown project stage."))
        if code == "awaiting_advance" and self.stage_code != "awaiting_advance":
            raise UserError(_("A started project cannot go back to Awaiting Advance Payment."))
        self.write({"stage_id": stage.id})
        return True

    def action_qc_complete(self, note=""):
        """QC finished: move to Deployment (or wait for the second payment first)."""
        self.ensure_one()
        if self.stage_code != "qc_check":
            raise UserError(_("The project is not in QC Check."))
        if not (self.env.user.has_group("otm_crm_project_management.group_otm_qc")
                or self.env.user.has_group("otm_crm_project_management.group_otm_project_manager")):
            raise AccessError(_("Only QC / Project Manager can complete QC."))
        open_bugs = self.bug_ids.filtered("is_open")
        if open_bugs:
            raise UserError(_("%s open bug(s) must be fixed and verified before QC can be completed.", len(open_bugs)))
        self.sudo().write({"qc_approved_by": self.env.uid, "qc_approved_date": fields.Datetime.now(),
                           "qc_note": (note or "").strip() or ("No bugs found" if not self.bug_ids else False)})
        target = "awaiting_second" if self._blocking_milestones("implementation") else "implementation"
        self.sudo().action_move_stage(target)
        self.sudo().message_post(body=_("QC completed by %s.", self.env.user.name))
        return target

    def action_override_stage(self, code, reason):
        self.ensure_one()
        if not (self.env.user.has_group("otm_crm_project_management.group_otm_project_manager")
                or self.env.user.has_group("otm_crm_project_management.group_otm_admin")):
            raise AccessError(_("Only a Project Manager or Administrator can override stage conditions."))
        if not reason or len(reason.strip()) < 5:
            raise UserError(_("A reason of at least 5 characters is mandatory for an override."))
        stage = self._get_stage(code)
        if not stage:
            raise UserError(_("Unknown project stage."))
        self.with_context(otm_override_reason=reason.strip()).write({"stage_id": stage.id})
        self.message_post(body=_("Stage override to %(s)s by %(u)s. Reason: %(r)s",
                                 s=stage.name, u=self.env.user.name, r=reason))
        return True

    def action_open_override_wizard(self):
        return {"type": "ir.actions.act_window", "res_model": "otm.stage.override.wizard", "view_mode": "form",
                "target": "new", "context": {"default_project_id": self.id}}

    def action_set_payment_plan(self, lines):
        """Rewrite the payment plan after the project exists. `lines`: [{id?, name, amount, due_date?, kind?}].
        Amounts must add up to the project value. Milestones with payments or an invoice are protected."""
        self.ensure_one()
        env = self.env
        if not (env.user.has_group("otm_crm_project_management.group_otm_admin")
                or env.user.has_group("otm_crm_project_management.group_otm_accountant")):
            raise UserError(_("Only Administrators and Accountants can change the payment plan."))
        value, cur = self.project_value, self.currency_id
        if not lines:
            raise UserError(_("The payment plan needs at least one milestone."))
        if cur.compare_amounts(sum(float(l.get("amount") or 0) for l in lines), value) != 0:
            raise UserError(_("Milestone amounts must add up to the project value %(v)s (now %(t)s).",
                              v=value, t=sum(float(l.get("amount") or 0) for l in lines)))
        existing = {m.id: m for m in self.milestone_ids}
        kept = {int(l["id"]) for l in lines if l.get("id")}
        has_invoice = "invoice_id" in env["otm.payment.milestone"]._fields
        cmds = []
        for mid, m in existing.items():
            if mid not in kept:
                if m.transaction_ids or (has_invoice and m.invoice_id):
                    raise UserError(_("'%s' already has a payment or invoice and cannot be removed.", m.name))
                cmds.append((2, mid))
        for seq, l in enumerate(lines, start=1):
            amount = float(l.get("amount") or 0)
            if amount <= 0 or not (l.get("name") or "").strip():
                raise UserError(_("Every milestone needs a name and an amount above zero."))
            vals = {"name": l["name"].strip(), "percentage": amount * 100.0 / value if value else 0.0,
                    "due_date": l.get("due_date") or False, "sequence": seq * 10}
            if l.get("id"):
                m = existing.get(int(l["id"]))
                if not m:
                    raise UserError(_("Unknown milestone."))
                if cur.compare_amounts(amount, m.paid_amount) < 0:
                    raise UserError(_("'%(m)s' already has %(p)s received; the amount cannot be lower.", m=m.name, p=m.paid_amount))
                if has_invoice and m.invoice_id and cur.compare_amounts(amount, m.expected_amount) != 0:
                    raise UserError(_("'%s' is already invoiced. Cancel the invoice in Accounting first to change its amount.", m.name))
                cmds.append((1, m.id, vals))
            else:
                vals.update(kind=l.get("kind") or "other")
                cmds.append((0, 0, vals))
        self.sudo().with_context(otm_plan_edit=True).write({"milestone_ids": cmds})
        self.sudo().message_post(body=_("Payment plan changed by %s.", env.user.name))
        self.env["otm.project.activity"].sudo().create({
            "project_id": self.id, "kind": "payment", "amount": 0, "user_id": env.uid,
            "note": _("Payment plan edited: %s", ", ".join("%s %s" % (l["name"], l["amount"]) for l in lines))})
        self.sudo()._on_payment_change()
        return True

    def _on_payment_change(self):
        """Called after a payment transaction is recorded or removed."""
        for p in self:
            if p.stage_code == "awaiting_advance" and p.milestone_ids and not p._blocking_milestones("development"):
                p.with_context(otm_stage_logged=True).write({"stage_id": p._get_stage("initiated").id})
                self.env["otm.project.activity"].sudo().create({
                    "project_id": p.id, "kind": "stage", "from_stage": _("Awaiting Advance Payment"),
                    "to_stage": _("Project Initiated"), "note": _("Advance payment received - project eligible for development.")})
                p.message_post(body=_("Advance received. The project is now eligible for development."))
            elif p.stage_code == "awaiting_second" and not p._blocking_milestones("implementation"):
                p.message_post(body=_("Required payment received. Implementation can start."))

    # ------------------------------------------------------------- UI
    def action_view_tasks(self):
        return {"type": "ir.actions.act_window", "name": _("Tasks"), "res_model": "otm.project.task",
                "view_mode": "kanban,list,form,calendar", "domain": [("project_id", "=", self.id)],
                "context": {"default_project_id": self.id}}

    def action_view_modules(self):
        return {"type": "ir.actions.act_window", "name": _("Modules"), "res_model": "otm.project.module",
                "view_mode": "list,form", "domain": [("project_id", "=", self.id)],
                "context": {"default_project_id": self.id}}

    @api.model
    def _cron_overdue_alerts(self):
        today = fields.Date.context_today(self)
        for t in self.env["otm.project.task"].search([("status", "not in", ("done",)), ("deadline", "<=", today),
                                                       ("user_id", "!=", False)]):
            if not t.activity_ids.filtered(lambda a: a.summary == "Task due"):
                t.activity_schedule("mail.mail_activity_data_todo", date_deadline=t.deadline,
                                    summary="Task due", user_id=t.user_id.id)


class OtmProjectActivity(models.Model):
    _name = "otm.project.activity"
    _description = "Project Audit Trail"
    _order = "date desc, id desc"

    project_id = fields.Many2one("otm.project", required=True, ondelete="cascade", index=True)
    date = fields.Datetime(default=fields.Datetime.now)
    user_id = fields.Many2one("res.users", default=lambda s: s.env.user)
    kind = fields.Selection([("stage", "Stage Change"), ("payment", "Payment"), ("override", "Override"),
                             ("note", "Note")], required=True, default="note")
    from_stage = fields.Char()
    to_stage = fields.Char()
    amount = fields.Float()
    note = fields.Char()

    def write(self, vals):
        raise UserError(_("The audit trail is read-only."))

    def unlink(self):
        if not self.env.su:
            raise UserError(_("The audit trail cannot be deleted."))
        return super().unlink()
