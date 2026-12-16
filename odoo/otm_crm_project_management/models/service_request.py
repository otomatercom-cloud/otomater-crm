from odoo import _, api, fields, models
from odoo.exceptions import AccessError, UserError

from .payment import METHODS
from .service import CYCLES, SERVICE_TYPES

G = "otm_crm_project_management.group_otm_"
REQ_STATE = [("draft", "Draft"), ("pending", "Waiting Management Approval"), ("approved", "Waiting Accounts Purchase"),
             ("purchased", "Purchased - Deployment Team to Receive"), ("delivered", "Delivered to Deployment"),
             ("rejected", "Rejected"), ("cancelled", "Cancelled")]
REQ_OPEN = ("draft", "pending", "approved", "purchased")
CUST_STATUS = [("none", "Not billed"), ("pending", "To collect"), ("partial", "Partly collected"), ("paid", "Collected")]


class OtmServiceRequest(models.Model):
    """Deployment team asks for a service (VPS, domain...) -> management approves -> accounts purchase ->
    deployment team receives it. The cost can be collected from the customer."""
    _name = "otm.service.request"
    _description = "Deployment Service Purchase Request"
    _inherit = ["mail.thread"]
    _order = "id desc"

    reference = fields.Char(default="New", copy=False, readonly=True, index=True)
    name = fields.Char(string="Service Needed", required=True, tracking=True, help="e.g. Production VPS 8GB")
    project_id = fields.Many2one("otm.project", required=True, ondelete="cascade", index=True, tracking=True)
    service_type = fields.Selection(SERVICE_TYPES, default="vps", required=True)
    requirement = fields.Text(string="Requirement / Configuration needed")
    currency_id = fields.Many2one(related="project_id.currency_id")
    estimated_cost = fields.Monetary(string="Estimated Cost", currency_field="currency_id", tracking=True)
    state = fields.Selection(REQ_STATE, default="draft", required=True, tracking=True, index=True, copy=False)
    is_open = fields.Boolean(compute="_compute_is_open", store=True, index=True)
    requested_by = fields.Many2one("res.users", default=lambda s: s.env.uid, readonly=True)
    approved_by = fields.Many2one("res.users", readonly=True, copy=False)
    approved_date = fields.Datetime(readonly=True, copy=False)
    reject_reason = fields.Text(copy=False)
    # accounts
    vendor_id = fields.Many2one("res.partner", string="Vendor")
    actual_cost = fields.Monetary(string="Purchase Amount", currency_field="currency_id", copy=False)
    purchase_ref = fields.Char(string="Purchase Reference / Invoice No.", copy=False)
    purchase_note = fields.Text(copy=False)
    purchased_by = fields.Many2one("res.users", readonly=True, copy=False)
    purchased_date = fields.Datetime(readonly=True, copy=False)
    expense_id = fields.Many2one("otm.project.expense", readonly=True, copy=False)
    # deployment
    service_id = fields.Many2one("otm.project.service", readonly=True, copy=False)
    handover_note = fields.Text(copy=False)
    delivered_date = fields.Datetime(readonly=True, copy=False)
    # customer collection
    bill_customer = fields.Boolean(string="Collect from customer", default=True, tracking=True)
    customer_charge = fields.Monetary(string="Amount to collect from customer", currency_field="currency_id", tracking=True)
    collection_ids = fields.One2many("otm.service.collection", "request_id", string="Customer Payments")
    customer_paid = fields.Monetary(compute="_compute_collection", store=True, currency_field="currency_id")
    customer_balance = fields.Monetary(compute="_compute_collection", store=True, currency_field="currency_id")
    customer_status = fields.Selection(CUST_STATUS, compute="_compute_collection", store=True, index=True)
    company_id = fields.Many2one(related="project_id.company_id", store=True)

    @api.depends("state")
    def _compute_is_open(self):
        for r in self:
            r.is_open = r.state in REQ_OPEN

    @api.depends("collection_ids.amount", "bill_customer", "customer_charge", "state")
    def _compute_collection(self):
        for r in self:
            paid = sum(r.collection_ids.mapped("amount"))
            billed = r.bill_customer and r.state not in ("rejected", "cancelled")
            r.customer_paid = paid
            r.customer_balance = max((r.customer_charge or 0.0) - paid, 0.0) if billed else 0.0
            if not billed or not r.customer_charge:
                r.customer_status = "none"
            elif paid >= r.customer_charge - 0.001:
                r.customer_status = "paid"
            else:
                r.customer_status = "partial" if paid else "pending"

    # ------------------------------------------------------------------ helpers
    def _users(self, *groups):
        ids = [self.env.ref(G + g).id for g in groups]
        return self.env["res.users"].sudo().search([("group_ids", "in", ids), ("share", "=", False)])

    def _notify(self, users, text):
        users = (users - self.env.user).filtered(lambda u: not u.share)
        for r in self:
            r.sudo().message_post(body="%s (%s)" % (text, r.project_id.name), partner_ids=users.partner_id.ids,
                                  message_type="notification", subtype_xmlid="mail.mt_note")

    def _need(self, *groups):
        if not any(self.env.user.has_group(G + g) for g in groups):
            raise AccessError(_("You are not allowed to do this step."))

    @api.model_create_multi
    def create(self, vals_list):
        for v in vals_list:
            if not v.get("reference") or v["reference"] == "New":
                v["reference"] = self.env["ir.sequence"].next_by_code("otm.service.request") or "New"
        recs = super().create(vals_list)
        for r in recs:
            if r.project_id.stage_code == "cancelled":
                raise UserError(_("Cannot request services for a cancelled project."))
            if r.bill_customer and not r.customer_charge:
                r.customer_charge = r.estimated_cost
        return recs

    def write(self, vals):
        locked = {"name", "project_id", "service_type", "estimated_cost", "bill_customer", "requirement"}
        if locked & set(vals):
            for r in self:
                if r.state not in ("draft", "rejected"):
                    raise UserError(_("Request %s is already submitted and can no longer be edited.", r.reference))
        if "customer_charge" in vals:
            for r in self:
                if r.state in ("delivered", "rejected", "cancelled") and not self.env.user.has_group(G + "admin"):
                    raise UserError(_("The customer amount can no longer be changed."))
        return super().write(vals)

    # --------------------------------------------------------------- workflow
    def action_submit(self):
        self._need("developer")
        for r in self:
            if r.state not in ("draft", "rejected"):
                raise UserError(_("Only draft or rejected requests can be submitted."))
            if r.estimated_cost <= 0:
                raise UserError(_("Enter the estimated cost before submitting."))
            r.write({"state": "pending", "reject_reason": False})
            r._notify(r._users("admin"), _("Service request %(r)s (%(n)s, %(a)s) needs management approval.",
                                           r=r.reference, n=r.name, a=r.estimated_cost))
        return True

    def action_approve(self):
        self._need("admin")
        for r in self:
            if r.state != "pending":
                raise UserError(_("Only requests waiting for approval can be approved."))
            r.write({"state": "approved", "approved_by": self.env.uid, "approved_date": fields.Datetime.now()})
            r._notify(r._users("accountant", "admin"), _("Service request %(r)s approved - accounts please purchase '%(n)s'.", r=r.reference, n=r.name))
            r._notify(r.requested_by, _("Your service request %s was approved.", r.reference))
        return True

    def action_reject(self, reason=""):
        self._need("admin")
        reason = (reason or "").strip()
        if not reason:
            raise UserError(_("Give a reason for rejecting."))
        for r in self:
            if r.state != "pending":
                raise UserError(_("Only requests waiting for approval can be rejected."))
            r.write({"state": "rejected", "reject_reason": reason})
            r._notify(r.requested_by, _("Service request %(r)s was rejected: %(x)s", r=r.reference, x=reason))
        return True

    def action_cancel(self):
        for r in self:
            if r.state not in ("draft", "pending", "approved"):
                raise UserError(_("This request can no longer be cancelled."))
            if r.state == "approved":
                self._need("admin")
            r.write({"state": "cancelled"})
        return True

    def action_purchase(self, actual_cost=0.0, reference="", vendor_id=False, note=""):
        self._need("accountant", "admin")
        for r in self:
            if r.state != "approved":
                raise UserError(_("Only approved requests can be purchased."))
            cost = float(actual_cost or r.estimated_cost)
            if cost <= 0:
                raise UserError(_("Enter the purchase amount."))
            category = self.env["otm.expense.category"].sudo().search([("name", "=", "Deployment Services")], limit=1) or \
                self.env["otm.expense.category"].sudo().create({"name": "Deployment Services"})
            exp = self.env["otm.project.expense"].sudo().with_context(otm_workflow=True).create({
                "name": "%s (%s)" % (r.name, r.reference), "project_id": r.project_id.id, "category_id": category.id,
                "vendor_id": vendor_id or r.vendor_id.id, "amount": cost, "approval_status": "approved",
                "description": r.requirement, "user_id": r.requested_by.id})
            exp.with_context(otm_workflow=True).write({"payment_status": "paid"})
            r.write({"state": "purchased", "actual_cost": cost, "purchase_ref": reference, "purchase_note": note,
                     "vendor_id": vendor_id or r.vendor_id.id, "purchased_by": self.env.uid,
                     "purchased_date": fields.Datetime.now(), "expense_id": exp.id})
            r._notify(r.requested_by | r.project_id.sudo().manager_id | r.project_id.sudo().developer_ids,
                      _("'%(n)s' (%(r)s) is purchased - deployment team please receive and set it up.", n=r.name, r=r.reference))
        return True

    def action_handover(self, note="", expiry_date=False, renewal_cycle="yearly", renewal_amount=0.0, provider=""):
        self._need("developer")
        for r in self:
            if r.state != "purchased":
                raise UserError(_("The service must be purchased by accounts first."))
            if not expiry_date:
                raise UserError(_("Enter the service expiry / renewal date."))
            svc = self.env["otm.project.service"].sudo().create({
                "name": r.name, "project_id": r.project_id.id, "service_type": r.service_type,
                "provider": provider or r.vendor_id.name or "", "configuration": (note or r.requirement or ""),
                "start_date": fields.Date.context_today(self), "expiry_date": expiry_date,
                "renewal_cycle": renewal_cycle or "yearly", "renewal_amount": renewal_amount or r.actual_cost})
            r.write({"state": "delivered", "handover_note": note, "service_id": svc.id, "delivered_date": fields.Datetime.now()})
            r._notify(r.project_id.sudo().manager_id | r._users("admin"), _("'%(n)s' received by the deployment team and added to project services.", n=r.name))
        return True

    def action_add_collection(self, amount, date=False, method="bank", reference="", notes=""):
        """Record money collected from the customer for this service."""
        self._need("accountant", "admin")
        self.ensure_one()
        amount = float(amount or 0)
        if not self.bill_customer:
            raise UserError(_("This service is not billed to the customer."))
        if self.state in ("draft", "pending", "rejected", "cancelled"):
            raise UserError(_("Collect payment after the request is approved."))
        if amount <= 0:
            raise UserError(_("Amount must be positive."))
        if amount > self.customer_balance + 0.001:
            raise UserError(_("Amount exceeds the balance to collect (%s).", self.customer_balance))
        self.env["otm.service.collection"].sudo().create({
            "request_id": self.id, "amount": amount, "date": date or fields.Date.context_today(self),
            "method": method or "bank", "reference": reference, "notes": notes, "user_id": self.env.uid})
        return True


class OtmServiceCollection(models.Model):
    _name = "otm.service.collection"
    _description = "Customer payment for a deployment service"
    _order = "date desc, id desc"

    request_id = fields.Many2one("otm.service.request", required=True, ondelete="cascade", index=True)
    project_id = fields.Many2one(related="request_id.project_id", store=True, index=True)
    currency_id = fields.Many2one(related="request_id.currency_id")
    date = fields.Date(default=fields.Date.context_today, required=True)
    amount = fields.Monetary(required=True, currency_field="currency_id")
    method = fields.Selection(METHODS, default="bank", required=True)
    reference = fields.Char(string="Transaction Reference")
    notes = fields.Text()
    user_id = fields.Many2one("res.users", default=lambda s: s.env.user, string="Recorded By")
