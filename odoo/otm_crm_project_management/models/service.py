from datetime import timedelta

from dateutil.relativedelta import relativedelta

from odoo import _, api, fields, models
from odoo.exceptions import UserError

SERVICE_TYPES = [("vps", "VPS / Server"), ("domain", "Domain"), ("ssl", "SSL Certificate"), ("hosting", "Hosting"),
                 ("email", "Email / Workspace"), ("api", "API / Subscription"), ("amc", "AMC / Support"),
                 ("other", "Other")]
CYCLES = [("monthly", "Monthly"), ("quarterly", "Quarterly"), ("half_yearly", "Half-yearly"), ("yearly", "Yearly"),
          ("two_yearly", "Every 2 years"), ("none", "One-time / manual")]
CYCLE_DELTA = {"monthly": relativedelta(months=1), "quarterly": relativedelta(months=3),
               "half_yearly": relativedelta(months=6), "yearly": relativedelta(years=1),
               "two_yearly": relativedelta(years=2)}
SERVICE_STATE = [("active", "Active"), ("expiring", "Expiring soon"), ("expired", "Expired"), ("closed", "Closed")]
G = "otm_crm_project_management.group_otm_"


class OtmProjectService(models.Model):
    _name = "otm.project.service"
    _description = "Project Service / Renewal (VPS, domain, SSL...)"
    _inherit = ["mail.thread"]
    _order = "expiry_date, id"

    name = fields.Char(string="Service Name", required=True, tracking=True, help="e.g. Production VPS, example.com domain")
    project_id = fields.Many2one("otm.project", required=True, ondelete="cascade", index=True, tracking=True)
    service_type = fields.Selection(SERVICE_TYPES, default="vps", required=True, tracking=True)
    provider = fields.Char(string="Provider / Vendor", help="e.g. Hetzner, GoDaddy, AWS")
    configuration = fields.Text(string="Configuration / Plan",
                                help="Plan, specs, IP, region, login URL. Do NOT store passwords here.")
    start_date = fields.Date()
    expiry_date = fields.Date(required=True, tracking=True, index=True)
    renewal_cycle = fields.Selection(CYCLES, default="yearly", required=True)
    currency_id = fields.Many2one(related="project_id.currency_id")
    renewal_amount = fields.Monetary(string="Renewal Amount", currency_field="currency_id", tracking=True)
    notify_days = fields.Integer(string="Notify before (days)", default=15)
    active = fields.Boolean(default=True)
    closed = fields.Boolean(string="Closed / Not renewing", tracking=True)
    state = fields.Selection(SERVICE_STATE, compute="_compute_state", store=True, index=True)
    days_left = fields.Integer(compute="_compute_state", store=True)
    last_notified = fields.Date(copy=False)
    renewal_ids = fields.One2many("otm.project.service.renewal", "service_id", string="Renewal History")
    company_id = fields.Many2one(related="project_id.company_id", store=True)

    @api.depends("expiry_date", "notify_days", "closed")
    def _compute_state(self):
        today = fields.Date.context_today(self)
        for s in self:
            if not s.expiry_date:
                s.state, s.days_left = "active", 0
                continue
            left = (s.expiry_date - today).days
            s.days_left = left
            s.state = "closed" if s.closed else "expired" if left < 0 else "expiring" if left <= s.notify_days else "active"

    @api.model
    def _cron_refresh_states(self):
        self.search([("closed", "=", False)])._compute_state()

    def action_renew(self, new_expiry=False, amount=False, paid_date=False, reference="", notes=""):
        """Record a renewal: extends the expiry (default: one cycle after the current expiry or today if lapsed)."""
        self.ensure_one()
        today = fields.Date.context_today(self)
        if not new_expiry:
            delta = CYCLE_DELTA.get(self.renewal_cycle)
            if not delta:
                raise UserError(_("Give the new expiry date (this service has no fixed renewal cycle)."))
            base = max(self.expiry_date or today, today)
            new_expiry = base + delta
        new_expiry = fields.Date.to_date(new_expiry)
        if self.expiry_date and new_expiry <= self.expiry_date:
            raise UserError(_("The new expiry date must be after the current one (%s).", self.expiry_date))
        self.env["otm.project.service.renewal"].create({
            "service_id": self.id, "old_expiry": self.expiry_date, "new_expiry": new_expiry,
            "amount": amount if amount not in (False, None, "") else self.renewal_amount,
            "date": paid_date or today, "reference": reference or False, "notes": notes or False})
        self.write({"expiry_date": new_expiry, "closed": False, "last_notified": False})
        if amount not in (False, None, "") and float(amount) != self.renewal_amount:
            self.renewal_amount = float(amount)
        self.message_post(body=_("Renewed until %(d)s by %(u)s.", d=new_expiry, u=self.env.user.name))
        return True

    # ------------------------------------------------------------ notifications
    def _recipients(self):
        users = self.env["res.users"].sudo().search([("group_ids", "in", [
            self.env.ref(G + "accountant").id, self.env.ref(G + "admin").id]), ("share", "=", False)])
        users |= self.mapped("project_id.manager_id")
        return users.partner_id

    def _should_notify(self, today):
        self.ensure_one()
        if self.closed or not self.expiry_date or self.last_notified == today:
            return False
        left = (self.expiry_date - today).days
        if left < 0:  # expired: notify at once, then repeat weekly until renewed or closed
            return not self.last_notified or (today - self.last_notified).days >= 7
        return left in {self.notify_days, 7, 3, 1, 0}

    @api.model
    def _cron_notify_expiry(self):
        today = fields.Date.context_today(self)
        horizon = today + timedelta(days=60)
        for s in self.search([("closed", "=", False), ("expiry_date", "<=", horizon)]):
            if not s._should_notify(today):
                continue
            left = (s.expiry_date - today).days
            when = _("expired %s day(s) ago", -left) if left < 0 else _("expires today") if left == 0 \
                else _("expires in %s day(s)", left)
            amount = _(" Renewal amount: %s.", s.renewal_amount) if s.renewal_amount else ""
            s.message_post(
                subject=_("Renewal due: %(n)s (%(p)s)", n=s.name, p=s.project_id.name),
                body=_("%(t)s '%(n)s' of project %(p)s %(w)s (%(d)s).%(a)s Please arrange the renewal payment.",
                       t=dict(SERVICE_TYPES).get(s.service_type), n=s.name, p=s.project_id.name, w=when,
                       d=s.expiry_date, a=amount),
                partner_ids=s._recipients().ids, message_type="notification", subtype_xmlid="mail.mt_note")
            s.last_notified = today


class OtmProjectServiceRenewal(models.Model):
    _name = "otm.project.service.renewal"
    _description = "Service Renewal History"
    _order = "date desc, id desc"

    service_id = fields.Many2one("otm.project.service", required=True, ondelete="cascade", index=True)
    project_id = fields.Many2one(related="service_id.project_id", store=True)
    currency_id = fields.Many2one(related="service_id.currency_id")
    date = fields.Date(default=fields.Date.context_today, string="Renewed On")
    old_expiry = fields.Date()
    new_expiry = fields.Date(required=True)
    amount = fields.Monetary(currency_field="currency_id")
    reference = fields.Char(string="Payment Reference")
    notes = fields.Text()
    user_id = fields.Many2one("res.users", default=lambda s: s.env.user, string="Recorded By")
