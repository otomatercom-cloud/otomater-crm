from odoo import _, api, fields, models
from odoo.exceptions import UserError

CATEGORIES = [("technical", "Technical Support"), ("bug", "Bug / Issue"), ("change", "Change Request"),
              ("billing", "Billing / Payment"), ("service", "Hosting / Service Renewal"), ("other", "Other")]
PRIORITIES = [("low", "Low"), ("normal", "Normal"), ("high", "High"), ("urgent", "Urgent")]
TICKET_STATE = [("open", "Open"), ("in_progress", "In Progress"), ("waiting_customer", "Waiting for Customer"),
                ("resolved", "Resolved"), ("closed", "Closed")]
G = "otm_crm_project_management.group_otm_"


class OtmSupportTicket(models.Model):
    _name = "otm.support.ticket"
    _description = "Customer Support Ticket"
    _inherit = ["mail.thread"]
    _order = "last_activity desc, id desc"

    name = fields.Char(string="Ticket", default="New", copy=False, readonly=True, index=True)
    project_id = fields.Many2one("otm.project", required=True, ondelete="cascade", index=True, tracking=True)
    partner_id = fields.Many2one(related="project_id.partner_id", store=True, index=True)
    subject = fields.Char(required=True, tracking=True)
    description = fields.Text()
    category = fields.Selection(CATEGORIES, default="technical", required=True, tracking=True)
    priority = fields.Selection(PRIORITIES, default="normal", required=True, tracking=True)
    state = fields.Selection(TICKET_STATE, default="open", required=True, tracking=True, index=True)
    assignee_id = fields.Many2one("res.users", string="Assigned To", tracking=True, index=True)
    from_portal = fields.Boolean(string="Raised from customer portal", readonly=True)
    needs_reply = fields.Boolean(string="Customer is waiting", compute="_compute_needs_reply", store=True, index=True)
    conversation_ids = fields.One2many("otm.support.message", "ticket_id", string="Conversation")
    last_activity = fields.Datetime(default=fields.Datetime.now, index=True)
    closed_date = fields.Datetime(copy=False)
    company_id = fields.Many2one(related="project_id.company_id", store=True)

    @api.depends("state", "conversation_ids.author_type", "conversation_ids.date")
    def _compute_needs_reply(self):
        for t in self:
            last = t.conversation_ids.sorted(lambda m: (m.date, m.id))[-1:] if t.conversation_ids else False
            t.needs_reply = bool(t.state in ("open", "in_progress") and (not last or last.author_type == "customer"))

    @api.model_create_multi
    def create(self, vals_list):
        for v in vals_list:
            if not v.get("name") or v["name"] == "New":
                v["name"] = self.env["ir.sequence"].next_by_code("otm.support.ticket") or "New"
            if not v.get("assignee_id") and v.get("project_id"):
                v["assignee_id"] = self.env["otm.project"].browse(v["project_id"]).sudo().manager_id.id
        tickets = super().create(vals_list)
        for t in tickets:
            if t.description:
                self.env["otm.support.message"].sudo().create({
                    "ticket_id": t.id, "author_type": "customer" if t.from_portal else "staff",
                    "user_id": False if t.from_portal else self.env.uid, "body": t.description})
            t._notify_staff(_("New support ticket %(n)s: %(s)s", n=t.name, s=t.subject))
        return tickets

    def _notify_staff(self, text):
        for t in self:
            users = t.assignee_id | t.project_id.sudo().manager_id
            if not users:
                users = self.env["res.users"].sudo().search([("group_ids", "in", [self.env.ref(G + "admin").id]), ("share", "=", False)])
            t.sudo().message_post(body="%s (%s)" % (text, t.project_id.name), partner_ids=users.partner_id.ids,
                                  message_type="notification", subtype_xmlid="mail.mt_note")

    def _touch(self, **vals):
        vals["last_activity"] = fields.Datetime.now()
        self.sudo().write(vals)

    # --------------------------------------------------------------- staff actions
    def action_reply(self, body, state=False, attachment_ids=None):
        self.ensure_one()
        body = (body or "").strip()
        if not body:
            raise UserError(_("Write a reply first."))
        self.env["otm.support.message"].create({"ticket_id": self.id, "author_type": "staff", "user_id": self.env.uid,
                                                "body": body, "attachment_ids": [(6, 0, attachment_ids or [])]})
        new_state = state or ("waiting_customer" if self.state in ("open", "in_progress") else self.state)
        self.action_set_state(new_state)
        return True

    def action_set_state(self, state):
        if state not in dict(TICKET_STATE):
            raise UserError(_("Unknown status."))
        for t in self:
            vals = {"state": state}
            vals["closed_date"] = fields.Datetime.now() if state in ("resolved", "closed") else False
            t._touch(**vals)
        return True


class OtmSupportMessage(models.Model):
    _name = "otm.support.message"
    _description = "Support Ticket Message"
    _order = "date, id"

    ticket_id = fields.Many2one("otm.support.ticket", required=True, ondelete="cascade", index=True)
    author_type = fields.Selection([("customer", "Customer"), ("staff", "Staff")], required=True)
    user_id = fields.Many2one("res.users", string="Staff")
    author_name = fields.Char(compute="_compute_author")
    body = fields.Text(required=True)
    date = fields.Datetime(default=fields.Datetime.now, index=True)
    attachment_ids = fields.Many2many("ir.attachment", string="Attachments")

    @api.depends("author_type", "user_id", "ticket_id.project_id")
    def _compute_author(self):
        for m in self:
            m.author_name = (m.user_id.name or _("Support")) if m.author_type == "staff" else \
                (m.ticket_id.project_id.sudo().partner_id.name or _("Customer"))

    @api.model_create_multi
    def create(self, vals_list):
        recs = super().create(vals_list)
        for m in recs:
            m.ticket_id.sudo()._touch()
            m.attachment_ids.sudo().write({"res_model": "otm.support.message", "res_id": m.id})
        return recs
