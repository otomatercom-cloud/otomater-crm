from odoo import _, api, fields, models
from odoo.exceptions import AccessError, UserError

BUG_STATE = [("open", "Open"), ("in_progress", "In Progress"), ("fixed", "Fixed - Waiting QC"),
             ("verified", "Verified"), ("reopened", "Reopened"), ("wontfix", "Won't Fix")]
BUG_OPEN = ("open", "in_progress", "fixed", "reopened")
SEVERITY = [("low", "Low"), ("medium", "Medium"), ("high", "High"), ("critical", "Critical")]
BUG_KIND = [("bug", "Bug"), ("issue", "Issue"), ("improvement", "Improvement")]
G = "otm_crm_project_management.group_otm_"


class OtmProjectBug(models.Model):
    _name = "otm.project.bug"
    _description = "QC Bug / Issue"
    _inherit = ["mail.thread"]
    _order = "id desc"

    reference = fields.Char(default="New", copy=False, readonly=True, index=True)
    title = fields.Char(required=True, tracking=True)
    description = fields.Text()
    project_id = fields.Many2one("otm.project", required=True, ondelete="cascade", index=True, tracking=True)
    module_id = fields.Many2one("otm.project.module", domain="[('project_id', '=', project_id)]")
    kind = fields.Selection(BUG_KIND, default="bug", required=True)
    severity = fields.Selection(SEVERITY, default="medium", required=True, tracking=True)
    state = fields.Selection(BUG_STATE, default="open", required=True, tracking=True, index=True)
    reported_by = fields.Many2one("res.users", default=lambda s: s.env.uid, readonly=True)
    assigned_to = fields.Many2one("res.users", string="Assigned Developer", tracking=True, index=True)
    fix_note = fields.Text()
    qc_note = fields.Text()
    fixed_date = fields.Datetime(copy=False)
    verified_date = fields.Datetime(copy=False)
    is_open = fields.Boolean(compute="_compute_is_open", store=True, index=True)
    company_id = fields.Many2one(related="project_id.company_id", store=True)

    @api.depends("state")
    def _compute_is_open(self):
        for b in self:
            b.is_open = b.state in BUG_OPEN

    # ----------------------------------------------------------------- helpers
    def _is_qc(self):
        u = self.env.user
        return u.has_group(G + "qc") or u.has_group(G + "project_manager")

    def _notify(self, users, text):
        users = (users - self.env.user).filtered(lambda u: not u.share)
        for b in self:
            b.sudo().message_post(body="%s (%s)" % (text, b.project_id.name), partner_ids=users.partner_id.ids,
                                  message_type="notification", subtype_xmlid="mail.mt_note")

    def _team(self):
        self.ensure_one()
        p = self.project_id.sudo()
        return self.assigned_to | p.developer_ids | p.manager_id

    @api.model_create_multi
    def create(self, vals_list):
        for v in vals_list:
            if not v.get("reference") or v["reference"] == "New":
                v["reference"] = self.env["ir.sequence"].next_by_code("otm.project.bug") or "New"
            if not v.get("assigned_to") and v.get("project_id"):
                devs = self.env["otm.project"].browse(v["project_id"]).sudo().developer_ids
                if len(devs) == 1:
                    v["assigned_to"] = devs.id
        bugs = super().create(vals_list)
        for b in bugs:
            if b.project_id.stage_code == "cancelled":
                raise UserError(_("Cannot report bugs on a cancelled project."))
            b._notify(b._team(), _("New %(k)s %(r)s (%(s)s): %(t)s", k=b.kind, r=b.reference, s=b.severity, t=b.title))
            # a completed QC round is re-opened when a new bug is found
        return bugs

    # ------------------------------------------------------------ developer side
    def action_start(self):
        for b in self:
            if b.state not in ("open", "reopened"):
                raise UserError(_("Only open or reopened bugs can be started."))
            b.write({"state": "in_progress", "assigned_to": b.assigned_to.id or self.env.uid})
        return True

    def action_mark_fixed(self, note=""):
        for b in self:
            if b.state not in ("open", "in_progress", "reopened"):
                raise UserError(_("This bug is not waiting for a fix."))
            b.write({"state": "fixed", "fix_note": (note or "").strip() or b.fix_note, "fixed_date": fields.Datetime.now()})
            b._notify(b.reported_by | b.project_id.sudo().manager_id,
                      _("%(r)s fixed by %(u)s - waiting for QC verification.", r=b.reference, u=self.env.user.name))
        return True

    # ---------------------------------------------------------------- QC side
    def action_verify(self, note=""):
        if not self._is_qc():
            raise AccessError(_("Only QC / Project Manager can verify a fix."))
        for b in self:
            if b.state != "fixed":
                raise UserError(_("Only fixed bugs can be verified."))
            b.write({"state": "verified", "qc_note": (note or "").strip() or b.qc_note, "verified_date": fields.Datetime.now()})
            b._notify(b.assigned_to, _("%(r)s verified by QC.", r=b.reference))
        return True

    def action_reopen(self, note=""):
        if not self._is_qc():
            raise AccessError(_("Only QC / Project Manager can reopen a bug."))
        note = (note or "").strip()
        if not note:
            raise UserError(_("Tell the developer what is still wrong."))
        for b in self:
            if b.state not in ("fixed", "verified", "wontfix"):
                raise UserError(_("Only fixed or closed bugs can be reopened."))
            b.write({"state": "reopened", "qc_note": note, "verified_date": False})
            b._notify(b.assigned_to | b.project_id.sudo().developer_ids, _("%(r)s reopened by QC: %(n)s", r=b.reference, n=note))
        return True

    def action_wontfix(self, note=""):
        if not self._is_qc():
            raise AccessError(_("Only QC / Project Manager can close a bug as Won't Fix."))
        for b in self:
            b.write({"state": "wontfix", "qc_note": (note or "").strip() or b.qc_note})
        return True
