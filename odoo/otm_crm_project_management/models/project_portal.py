import secrets

from werkzeug.security import generate_password_hash

from odoo import _, api, fields, models
from odoo.exceptions import UserError

CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"  # no 0/O/1/I/L: easy to read out on a call
PW_ALPHABET = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789"
G = "otm_crm_project_management.group_otm_"


class OtmProjectPortal(models.Model):
    _inherit = "otm.project"

    service_code = fields.Char(string="Service Code", readonly=True, copy=False, index=True,
                               help="Customer's ID for technical support and the customer portal.")
    portal_enabled = fields.Boolean(string="Portal Access Enabled", default=True)
    portal_pw_hash = fields.Char(copy=False, groups="otm_crm_project_management.group_otm_admin")
    portal_fails = fields.Integer(copy=False, groups="otm_crm_project_management.group_otm_admin")
    portal_locked_until = fields.Datetime(copy=False, groups="otm_crm_project_management.group_otm_admin")
    portal_last_login = fields.Datetime(copy=False, readonly=True)
    portal_has_password = fields.Boolean(compute="_compute_portal_has_password", string="Portal password set")
    ticket_ids = fields.One2many("otm.support.ticket", "project_id", string="Support Tickets")
    open_ticket_count = fields.Integer(compute="_compute_ticket_count")

    _service_code_uniq = models.Constraint("unique(service_code)", "Service code must be unique.")

    def _compute_portal_has_password(self):
        for p in self:
            p.portal_has_password = bool(p.sudo().portal_pw_hash)

    def _compute_ticket_count(self):
        data = {r["project_id"][0]: r["project_id_count"] for r in self.env["otm.support.ticket"].sudo().read_group(
            [("project_id", "in", self.ids), ("state", "in", ("open", "in_progress", "waiting_customer"))],
            ["project_id"], ["project_id"])} if self.ids else {}
        for p in self:
            p.open_ticket_count = data.get(p.id, 0)

    @api.model
    def _new_service_code(self):
        while True:
            code = "OTM-" + "".join(secrets.choice(CODE_ALPHABET) for _ in range(6))
            if not self.sudo().with_context(active_test=False).search_count([("service_code", "=", code)]):
                return code

    @api.model
    def _ensure_service_codes(self):
        for p in self.sudo().with_context(active_test=False).search([("service_code", "=", False)]):
            p.service_code = self._new_service_code()

    @api.model_create_multi
    def create(self, vals_list):
        for v in vals_list:
            if not v.get("service_code"):
                v["service_code"] = self._new_service_code()
        return super().create(vals_list)

    def action_reset_portal_password(self):
        """Generate a new portal password. Returned ONCE (only the hash is stored)."""
        self.ensure_one()
        u = self.env.user
        if not (u.has_group(G + "admin") or u.has_group(G + "project_manager") or u.has_group(G + "accountant")):
            raise UserError(_("Only Administrators, Project Managers and Accountants can reset portal access."))
        pw = "".join(secrets.choice(PW_ALPHABET) for _ in range(10))
        p = self.sudo()
        p.write({"portal_pw_hash": generate_password_hash(pw), "portal_fails": 0, "portal_locked_until": False,
                 "portal_enabled": True})
        p.message_post(body=_("Customer portal password was reset by %s.", u.name))
        return {"service_code": p.service_code, "password": pw}

    def action_set_portal_enabled(self, enabled):
        self.ensure_one()
        u = self.env.user
        if not (u.has_group(G + "admin") or u.has_group(G + "project_manager")):
            raise UserError(_("Only Administrators and Project Managers can change portal access."))
        self.sudo().write({"portal_enabled": bool(enabled)})
        return True
