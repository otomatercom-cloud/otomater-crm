from odoo import _, api, fields, models
from odoo.exceptions import AccessError, UserError, ValidationError

APPROVAL = [("draft", "Draft"), ("pending", "Pending Approval"), ("approved", "Approved"), ("rejected", "Rejected")]
PAYSTATUS = [("unpaid", "Unpaid"), ("paid", "Paid")]


class OtmProjectExpense(models.Model):
    _name = "otm.project.expense"
    _description = "Project Expense / External Purchase"
    _inherit = ["mail.thread", "mail.activity.mixin"]
    _order = "purchase_date desc, id desc"

    name = fields.Char(string="Purchase / Service Name", required=True, tracking=True)
    project_id = fields.Many2one("otm.project", required=True, ondelete="cascade", index=True, tracking=True)
    category_id = fields.Many2one("otm.expense.category", string="Expense Category", required=True)
    vendor_id = fields.Many2one("res.partner", string="Vendor")
    description = fields.Text()
    purchase_date = fields.Date(default=fields.Date.context_today, required=True)
    currency_id = fields.Many2one("res.currency", related="project_id.currency_id")
    amount = fields.Monetary(required=True, tracking=True, currency_field="currency_id")
    tax_amount = fields.Monetary(string="Tax", currency_field="currency_id")
    total_amount = fields.Monetary(compute="_compute_total", store=True, currency_field="currency_id")
    payment_status = fields.Selection(PAYSTATUS, default="unpaid", tracking=True, index=True)
    invoice_attachment_ids = fields.Many2many("ir.attachment", string="Invoice Attachment")
    user_id = fields.Many2one("res.users", string="Assigned Employee", default=lambda s: s.env.user)
    approval_status = fields.Selection(APPROVAL, default="draft", tracking=True, index=True, copy=False)
    notes = fields.Text()
    company_id = fields.Many2one(related="project_id.company_id", store=True)

    @api.depends("amount", "tax_amount")
    def _compute_total(self):
        for e in self:
            e.total_amount = e.amount + e.tax_amount

    @api.constrains("amount", "tax_amount")
    def _check_amount(self):
        for e in self:
            if e.amount <= 0 or e.tax_amount < 0:
                raise ValidationError(_("Amount must be positive and tax cannot be negative."))

    def write(self, vals):
        guarded = {"amount", "tax_amount", "project_id", "category_id", "vendor_id", "name"}
        if guarded & set(vals):
            for e in self:
                if e.approval_status in ("approved", "rejected"):
                    raise UserError(_("Expense '%s' is %s and can no longer be edited.", e.name, e.approval_status))
        if "approval_status" in vals and not self.env.context.get("otm_workflow") and not self.env.su:
            raise UserError(_("Use the Submit / Approve / Reject actions."))
        if "payment_status" in vals and vals["payment_status"] == "paid":
            for e in self:
                if e.approval_status != "approved":
                    raise UserError(_("Only approved expenses can be marked paid."))
        return super().write(vals)

    def _can_approve(self):
        u = self.env.user
        return any(u.has_group("otm_crm_project_management.%s" % g)
                   for g in ("group_otm_admin", "group_otm_accountant", "group_otm_project_manager"))

    def action_submit(self):
        for e in self:
            if e.approval_status not in ("draft", "rejected"):
                raise UserError(_("Only draft or rejected expenses can be submitted."))
            e.with_context(otm_workflow=True).approval_status = "pending"
        return True

    def action_approve(self):
        if not self._can_approve():
            raise AccessError(_("You are not allowed to approve expenses."))
        for e in self:
            if e.approval_status != "pending":
                raise UserError(_("Only pending expenses can be approved."))
            e.with_context(otm_workflow=True).approval_status = "approved"
            e.message_post(body=_("Approved by %s", self.env.user.name))
        return True

    def action_reject(self, reason=False):
        if not self._can_approve():
            raise AccessError(_("You are not allowed to reject expenses."))
        for e in self:
            if e.approval_status != "pending":
                raise UserError(_("Only pending expenses can be rejected."))
            e.with_context(otm_workflow=True).approval_status = "rejected"
            e.message_post(body=_("Rejected by %(u)s. %(r)s", u=self.env.user.name, r=reason or ""))
        return True

    def action_mark_paid(self):
        if not self._can_approve():
            raise AccessError(_("You are not allowed to mark expenses paid."))
        self.write({"payment_status": "paid"})
        return True
