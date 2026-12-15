from odoo import _, api, fields, models
from odoo.exceptions import UserError, ValidationError

COMM_TYPES = [("percent", "Percentage of quotation total"), ("fixed", "Flat amount")]
COMM_STATE = [("pending", "Not earned yet"), ("partial", "Partly earned"), ("earned", "Fully earned"),
              ("paid", "Paid out")]


class OtmReferrer(models.Model):
    _name = "otm.referrer"
    _description = "Referrer (Commission Agent)"
    _order = "name"

    name = fields.Char(string="Referrer Name", required=True)
    phone = fields.Char(string="Phone")
    payout_details = fields.Text(string="Bank / UPI details", help="Where the commission should be paid.")
    active = fields.Boolean(default=True)
    commission_ids = fields.One2many("otm.referral.commission", "referrer_id", string="Commissions")
    lead_count = fields.Integer(compute="_compute_totals")
    commission_total = fields.Float(compute="_compute_totals", string="Total Commission")
    earned_amount = fields.Float(compute="_compute_totals", string="Earned (customer paid)")
    paid_amount = fields.Float(compute="_compute_totals", string="Paid Out")
    payable_amount = fields.Float(compute="_compute_totals", string="Payable Now")

    @api.depends("commission_ids.total_commission", "commission_ids.earned_amount", "commission_ids.paid_amount")
    def _compute_totals(self):
        for r in self:
            cs = r.commission_ids.sudo()
            r.lead_count = len(cs)
            r.commission_total = sum(cs.mapped("total_commission"))
            r.earned_amount = sum(cs.mapped("earned_amount"))
            r.paid_amount = sum(cs.mapped("paid_amount"))
            r.payable_amount = sum(cs.mapped("payable_amount"))

    _name_uniq = models.Constraint("unique(name, phone)", "This referrer already exists.")


class OtmReferralCommission(models.Model):
    _name = "otm.referral.commission"
    _description = "Referral Commission"
    _inherit = ["mail.thread"]
    _order = "id desc"

    referrer_id = fields.Many2one("otm.referrer", required=True, index=True, ondelete="restrict")
    lead_id = fields.Many2one("otm.lead", required=True, index=True, ondelete="cascade")
    project_id = fields.Many2one("otm.project", required=True, index=True, ondelete="cascade")
    currency_id = fields.Many2one(related="project_id.currency_id")
    commission_type = fields.Selection(COMM_TYPES, required=True, default="percent", tracking=True)
    commission_value = fields.Float(string="Rate / Amount", required=True, tracking=True)
    project_value = fields.Monetary(related="project_id.project_value", currency_field="currency_id")
    amount_received = fields.Monetary(related="project_id.amount_received", currency_field="currency_id")
    total_commission = fields.Monetary(compute="_compute_amounts", store=True, currency_field="currency_id")
    earned_amount = fields.Monetary(compute="_compute_amounts", store=True, currency_field="currency_id",
                                    help="Commission earned in proportion to what the customer has paid.")
    paid_amount = fields.Monetary(compute="_compute_amounts", store=True, currency_field="currency_id")
    payable_amount = fields.Monetary(compute="_compute_amounts", store=True, currency_field="currency_id")
    state = fields.Selection(COMM_STATE, compute="_compute_amounts", store=True, index=True)
    payout_ids = fields.One2many("otm.referral.payout", "commission_id", string="Payouts")
    company_id = fields.Many2one(related="project_id.company_id", store=True)

    _uniq_project = models.Constraint("unique(project_id)", "A project can have only one referral commission.")

    @api.constrains("commission_value", "commission_type")
    def _check_value(self):
        for c in self:
            if c.commission_value < 0 or (c.commission_type == "percent" and c.commission_value > 100):
                raise ValidationError(_("Invalid commission rate / amount."))

    @api.depends("commission_type", "commission_value", "project_id.project_value", "project_id.amount_received",
                 "payout_ids.amount")
    def _compute_amounts(self):
        for c in self:
            cur = c.currency_id
            value = c.project_id.project_value
            total = value * c.commission_value / 100.0 if c.commission_type == "percent" else c.commission_value
            total = cur.round(total) if cur else total
            ratio = min(c.project_id.amount_received / value, 1.0) if value else 0.0
            earned = cur.round(total * ratio) if cur else total * ratio
            paid = sum(c.payout_ids.mapped("amount"))
            c.total_commission = total
            c.earned_amount = earned
            c.paid_amount = paid
            c.payable_amount = max(earned - paid, 0.0)
            if total and paid >= total - (cur.rounding if cur else 0.01):
                c.state = "paid"
            elif total and earned >= total - (cur.rounding if cur else 0.01):
                c.state = "earned"
            elif earned > 0:
                c.state = "partial"
            else:
                c.state = "pending"

    def action_add_payout(self, amount, date=False, method="bank", reference="", notes=""):
        self.ensure_one()
        return self.env["otm.referral.payout"].create({
            "commission_id": self.id, "amount": amount, "date": date or fields.Date.context_today(self),
            "method": method, "reference": reference, "notes": notes}).id


class OtmReferralPayout(models.Model):
    _name = "otm.referral.payout"
    _description = "Referral Commission Payout"
    _order = "date desc, id desc"

    commission_id = fields.Many2one("otm.referral.commission", required=True, ondelete="cascade", index=True)
    referrer_id = fields.Many2one(related="commission_id.referrer_id", store=True, index=True)
    project_id = fields.Many2one(related="commission_id.project_id", store=True)
    currency_id = fields.Many2one(related="commission_id.currency_id")
    amount = fields.Monetary(required=True, currency_field="currency_id")
    date = fields.Date(default=fields.Date.context_today, required=True)
    method = fields.Selection([("bank", "Bank Transfer"), ("upi", "UPI"), ("cash", "Cash"), ("cheque", "Cheque"),
                               ("other", "Other")], default="bank", required=True)
    reference = fields.Char()
    notes = fields.Text()
    user_id = fields.Many2one("res.users", default=lambda s: s.env.user, string="Paid By")

    @api.constrains("amount")
    def _check_amount(self):
        for p in self:
            c = p.commission_id.sudo()
            if p.amount <= 0:
                raise ValidationError(_("Payout amount must be greater than zero."))
            if c.currency_id.compare_amounts(c.paid_amount, c.earned_amount) > 0:
                raise ValidationError(_("Payout exceeds the commission earned so far (%(e)s). The customer must pay "
                                        "more before more commission can be released.", e=c.earned_amount))

    @api.model_create_multi
    def create(self, vals_list):
        recs = super().create(vals_list)
        for p in recs:
            p.commission_id.message_post(body=_("Commission payout of %(a)s to %(r)s recorded.",
                                                a=p.amount, r=p.referrer_id.name))
        return recs

    def unlink(self):
        if not self.env.su and not self.env.user.has_group("otm_crm_project_management.group_otm_admin"):
            raise UserError(_("Only an Administrator can delete a payout."))
        return super().unlink()
