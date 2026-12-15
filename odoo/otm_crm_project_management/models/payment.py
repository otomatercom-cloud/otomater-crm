from odoo import _, api, fields, models
from odoo.exceptions import UserError, ValidationError

from .config import GATE_CODES

PAY_STATUS = [("pending", "Pending"), ("partial", "Partially Paid"), ("paid", "Paid"), ("overdue", "Overdue")]
KINDS = [("advance", "Advance"), ("dev_complete", "Development Completion"),
         ("pre_impl", "Before Implementation"), ("final", "Final"), ("other", "Other")]
METHODS = [("bank", "Bank Transfer"), ("upi", "UPI"), ("cash", "Cash"), ("cheque", "Cheque"),
           ("card", "Card"), ("other", "Other")]


class OtmPaymentTemplate(models.Model):
    _name = "otm.payment.template"
    _description = "Payment Percentage Template"
    _order = "sequence, name"

    name = fields.Char(required=True)
    sequence = fields.Integer(default=10)
    active = fields.Boolean(default=True)
    line_ids = fields.One2many("otm.payment.template.line", "template_id", string="Milestones", copy=True)
    total_percent = fields.Float(compute="_compute_total", store=True, string="Total %")

    @api.depends("line_ids.percentage")
    def _compute_total(self):
        for t in self:
            t.total_percent = sum(t.line_ids.mapped("percentage"))

    @api.constrains("line_ids", "total_percent")
    def _check_total(self):
        for t in self:
            if t.line_ids and abs(sum(t.line_ids.mapped("percentage")) - 100.0) > 0.001:
                raise ValidationError(_("Milestone percentages of template '%(n)s' must total exactly 100%% (now %(t)s%%).",
                                        n=t.name, t=sum(t.line_ids.mapped("percentage"))))

    @api.constrains("line_ids")
    def _check_has_lines(self):
        for t in self:
            if not t.line_ids:
                raise ValidationError(_("A payment template needs at least one milestone."))


class OtmPaymentTemplateLine(models.Model):
    _name = "otm.payment.template.line"
    _description = "Payment Template Milestone"
    _order = "sequence, id"

    template_id = fields.Many2one("otm.payment.template", required=True, ondelete="cascade")
    sequence = fields.Integer(default=10)
    name = fields.Char(string="Milestone Name", required=True)
    percentage = fields.Float(required=True)
    kind = fields.Selection(KINDS, default="other", required=True)
    gate_stage = fields.Selection(GATE_CODES, string="Must be paid before stage",
                                  help="The project cannot reach this stage until the milestone is fully paid.")
    due_days = fields.Integer(string="Due after (days)", default=0,
                              help="Days after project creation. Used to suggest the milestone due date.")

    @api.constrains("percentage")
    def _check_pct(self):
        for l in self:
            if l.percentage <= 0 or l.percentage > 100:
                raise ValidationError(_("Each milestone percentage must be between 0 and 100."))


class OtmPaymentMilestone(models.Model):
    _name = "otm.payment.milestone"
    _description = "Payment Milestone"
    _inherit = ["mail.thread"]
    _order = "project_id, sequence, id"

    project_id = fields.Many2one("otm.project", required=True, ondelete="cascade", index=True)
    sequence = fields.Integer(default=10)
    name = fields.Char(string="Milestone Name", required=True)
    percentage = fields.Float(required=True)
    kind = fields.Selection(KINDS, default="other")
    gate_stage = fields.Selection(GATE_CODES, string="Must be paid before stage")
    currency_id = fields.Many2one("res.currency", related="project_id.currency_id")
    expected_amount = fields.Monetary(compute="_compute_expected", store=True, currency_field="currency_id")
    paid_amount = fields.Monetary(compute="_compute_paid", store=True, currency_field="currency_id")
    pending_amount = fields.Monetary(compute="_compute_paid", store=True, currency_field="currency_id")
    due_date = fields.Date(tracking=True)
    payment_status = fields.Selection(PAY_STATUS, compute="_compute_status", store=True, index=True, tracking=True)
    payment_date = fields.Date(compute="_compute_paid", store=True, string="Last Payment Date")
    payment_method = fields.Selection(METHODS, compute="_compute_paid", store=True, string="Last Payment Method")
    transaction_reference = fields.Char(compute="_compute_paid", store=True, string="Last Transaction Reference")
    notes = fields.Text()
    transaction_ids = fields.One2many("otm.payment.transaction", "milestone_id", string="Transactions")
    company_id = fields.Many2one(related="project_id.company_id", store=True)

    @api.depends("percentage", "project_id.project_value", "project_id.milestone_ids.percentage")
    def _compute_expected(self):
        for m in self:
            value = m.project_id.project_value
            rounding = m.currency_id.rounding or 0.01
            siblings = m.project_id.milestone_ids.sorted(lambda x: (x.sequence, x.id or 0))
            if siblings and m == siblings[-1] and len(siblings) > 1:
                others = sum(round(value * s.percentage / 100.0 / rounding) * rounding for s in siblings[:-1])
                m.expected_amount = value - others
            else:
                m.expected_amount = round(value * m.percentage / 100.0 / rounding) * rounding

    @api.depends("transaction_ids.amount", "transaction_ids.date", "expected_amount")
    def _compute_paid(self):
        for m in self:
            tx = m.transaction_ids.sorted(lambda t: (t.date or fields.Date.today(), t.id or 0))
            m.paid_amount = sum(tx.mapped("amount"))
            m.pending_amount = max(m.expected_amount - m.paid_amount, 0.0)
            last = tx[-1:] if tx else tx
            m.payment_date = last.date if last else False
            m.payment_method = last.method if last else False
            m.transaction_reference = last.reference if last else False

    @api.depends("paid_amount", "expected_amount", "due_date")
    def _compute_status(self):
        today = fields.Date.context_today(self)
        for m in self:
            cur = m.currency_id
            if m.expected_amount and cur.compare_amounts(m.paid_amount, m.expected_amount) >= 0:
                m.payment_status = "paid"
            elif m.due_date and m.due_date < today:
                m.payment_status = "overdue"
            elif m.paid_amount > 0:
                m.payment_status = "partial"
            else:
                m.payment_status = "pending"

    @api.constrains("project_id", "percentage")
    def _check_project_total(self):
        if self.env.context.get("otm_plan_edit"):
            return  # action_set_payment_plan validates the whole plan itself
        for p in self.mapped("project_id"):
            total = sum(p.milestone_ids.mapped("percentage"))
            if p.milestone_ids and abs(total - 100.0) > 0.001:
                raise ValidationError(_("Project milestone percentages must total 100%% (now %s%%).", total))

    @api.model
    def _cron_refresh_overdue(self):
        recs = self.search([("payment_status", "in", ("pending", "partial")), ("due_date", "<", fields.Date.context_today(self))])
        recs._compute_status()


class OtmPaymentTransaction(models.Model):
    _name = "otm.payment.transaction"
    _description = "Payment Transaction"
    _order = "date desc, id desc"

    milestone_id = fields.Many2one("otm.payment.milestone", required=True, ondelete="restrict", index=True)
    project_id = fields.Many2one(related="milestone_id.project_id", store=True, index=True)
    currency_id = fields.Many2one(related="milestone_id.currency_id")
    amount = fields.Monetary(required=True, currency_field="currency_id")
    date = fields.Date(default=fields.Date.context_today, required=True)
    method = fields.Selection(METHODS, default="bank", required=True)
    reference = fields.Char(string="Transaction Reference")
    notes = fields.Text()
    attachment_ids = fields.Many2many("ir.attachment", string="Payment Proof")
    user_id = fields.Many2one("res.users", default=lambda s: s.env.user, string="Recorded By")

    @api.constrains("amount", "milestone_id")
    def _check_amount(self):
        for t in self:
            if t.amount <= 0:
                raise ValidationError(_("Payment amount must be greater than zero."))
            m = t.milestone_id
            if m.currency_id.compare_amounts(sum(m.transaction_ids.mapped("amount")), m.expected_amount) > 0:
                raise ValidationError(_("Payments for '%(m)s' would exceed the expected amount %(a)s.",
                                        m=m.name, a=m.expected_amount))

    @api.model_create_multi
    def create(self, vals_list):
        recs = super().create(vals_list)
        for t in recs:
            self.env["otm.project.activity"].sudo().create({
                "project_id": t.project_id.id, "kind": "payment", "amount": t.amount,
                "note": _("%(a)s received for %(m)s via %(me)s (ref %(r)s)", a=t.amount, m=t.milestone_id.name,
                          me=dict(METHODS).get(t.method), r=t.reference or "-"), "user_id": self.env.uid})
        recs.mapped("project_id").sudo()._on_payment_change()
        return recs

    def write(self, vals):
        if {"amount", "milestone_id"} & set(vals) and not self.env.su and \
                not self.env.user.has_group("otm_crm_project_management.group_otm_admin"):
            raise UserError(_("Recorded payments cannot be edited. Ask an Administrator, or add a new transaction."))
        res = super().write(vals)
        self.mapped("project_id").sudo()._on_payment_change()
        return res

    def unlink(self):
        if not self.env.su and not self.env.user.has_group("otm_crm_project_management.group_otm_admin"):
            raise UserError(_("Only an Administrator can delete a payment transaction."))
        projects = self.mapped("project_id")
        for t in self:
            self.env["otm.project.activity"].sudo().create({
                "project_id": t.project_id.id, "kind": "payment", "amount": -t.amount,
                "note": _("Payment of %(a)s for %(m)s deleted", a=t.amount, m=t.milestone_id.name),
                "user_id": self.env.uid})
        res = super().unlink()
        projects.sudo()._on_payment_change()
        return res
