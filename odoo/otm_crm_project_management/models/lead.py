import re

from odoo import _, api, fields, models
from odoo.exceptions import UserError, ValidationError

QUALITY = [("hot", "Hot"), ("warm", "Warm"), ("cold", "Cold"), ("won", "Win"), ("lost", "Lost")]
ACTIVITY_KINDS = [("note", "Note"), ("call", "Call"), ("meeting", "Meeting"), ("followup", "Follow-up")]


def normalize_mobile(value):
    digits = re.sub(r"\D", "", value or "")
    return digits[-10:] if len(digits) >= 10 else digits


class OtmLead(models.Model):
    _name = "otm.lead"
    _description = "Lead"
    _inherit = ["mail.thread", "mail.activity.mixin"]
    _order = "id desc"

    name = fields.Char(string="Lead Reference", default="New", copy=False, readonly=True, index=True)
    contact_name = fields.Char(string="Contact Person Name", required=True, tracking=True)
    mobile = fields.Char(string="Mobile Number", required=True, tracking=True)
    mobile_key = fields.Char(compute="_compute_mobile_key", store=True, index=True)
    email = fields.Char(string="Email Address")
    company_name = fields.Char(string="Company Name")
    place = fields.Char(string="Place / Location")
    country_id = fields.Many2one("res.country", string="Country")
    source_id = fields.Many2one("otm.lead.source", string="Lead Source")
    user_id = fields.Many2one("res.users", string="Assigned Salesperson", default=lambda s: s.env.user,
                              tracking=True, index=True)
    lead_date = fields.Date(string="Lead Created Date", default=fields.Date.context_today)
    notes = fields.Text(string="Notes / Requirements")
    product_ids = fields.Many2many("otm.product", string="Products / Services")
    quality = fields.Selection(QUALITY, string="Lead Quality", default="warm", tracking=True, index=True)
    stage_id = fields.Many2one("otm.pipeline.stage", string="Pipeline Status", tracking=True, index=True,
                               group_expand="_read_group_stage_ids", default=lambda s: s._default_stage(),
                               copy=False)
    stage_code = fields.Selection(related="stage_id.code", store=True, string="Stage Code Value")
    lost_reason_id = fields.Many2one("otm.lost.reason", string="Lost Reason", tracking=True, copy=False)
    lost_note = fields.Text(copy=False)
    next_followup_date = fields.Date(string="Next Follow-up", tracking=True)
    activity_log_ids = fields.One2many("otm.lead.activity", "lead_id", string="Activity History")
    quotation_ids = fields.One2many("otm.quotation", "lead_id", string="Quotation Records")
    quotation_count = fields.Integer(compute="_compute_counts")
    project_id = fields.Many2one("otm.project", string="Project", copy=False, readonly=True)
    partner_id = fields.Many2one("res.partner", string="Customer", copy=False, readonly=True)
    company_id = fields.Many2one("res.company", default=lambda s: s.env.company, index=True)
    confirmed_date = fields.Date(copy=False, readonly=True)
    referrer_id = fields.Many2one("otm.referrer", string="Referred By", tracking=True)
    commission_type = fields.Selection([("percent", "Percentage"), ("fixed", "Flat amount")], string="Commission Type",
                                       default="percent")
    commission_value = fields.Float(string="Commission Rate / Amount")

    # ------------------------------------------------------------------ helpers
    @api.model
    def _default_stage(self):
        return self.env["otm.pipeline.stage"].search([("code", "=", "new")], limit=1)

    @api.model
    def _read_group_stage_ids(self, stages, domain):
        return stages.search([], order="sequence, id")

    @api.depends("mobile")
    def _compute_mobile_key(self):
        for rec in self:
            rec.mobile_key = normalize_mobile(rec.mobile)

    def _compute_counts(self):
        data = {g.id: c for g, c in self.env["otm.quotation"]._read_group(
            [("lead_id", "in", self.ids)], ["lead_id"], ["__count"])}
        for rec in self:
            rec.quotation_count = data.get(rec.id, 0)

    @api.constrains("mobile")
    def _check_mobile(self):
        for rec in self:
            digits = re.sub(r"\D", "", rec.mobile or "")
            if not 7 <= len(digits) <= 15 or not re.fullmatch(r"\+?[\d\s\-()]+", rec.mobile.strip()):
                raise ValidationError(_("Enter a valid mobile number (7 to 15 digits)."))

    @api.constrains("stage_id", "lost_reason_id")
    def _check_lost_reason(self):
        for rec in self:
            if rec.stage_code == "lost" and not rec.lost_reason_id:
                raise ValidationError(_("A Lost Reason is mandatory when a lead is marked Lost."))

    # --------------------------------------------------------------- duplicates
    @api.model
    def find_duplicates(self, mobile, exclude_id=False):
        key = normalize_mobile(mobile)
        if len(key) < 7:
            return []
        domain = [("mobile_key", "=", key)]
        if exclude_id:
            domain.append(("id", "!=", exclude_id))
        leads = self.search(domain)
        return [{
            "id": l.id, "name": l.name, "contact_name": l.contact_name, "company_name": l.company_name or "",
            "mobile": l.mobile, "stage": l.stage_id.name or "", "quality": l.quality,
            "salesperson": l.user_id.name or "", "created": str(l.lead_date or ""),
        } for l in leads]

    @api.onchange("mobile")
    def _onchange_mobile(self):
        if self.mobile:
            dups = self.find_duplicates(self.mobile, self._origin.id)
            if dups:
                lines = ", ".join("%s (%s, %s)" % (d["name"], d["contact_name"], d["stage"]) for d in dups)
                return {"warning": {"title": _("Duplicate mobile number"),
                                    "message": _("Existing lead(s) with this number: %s", lines)}}

    @api.model_create_multi
    def create(self, vals_list):
        seq = self.env["ir.sequence"]
        for vals in vals_list:
            if not vals.get("name") or vals["name"] == "New":
                vals["name"] = seq.next_by_code("otm.lead") or "New"
            if vals.get("mobile") and not self.env.context.get("otm_confirm_duplicate"):
                dups = self.find_duplicates(vals["mobile"])
                if dups:
                    d = dups[0]
                    raise ValidationError(_(
                        "DUPLICATE_MOBILE: a lead with this mobile number already exists: %(ref)s - %(who)s "
                        "(%(stage)s, salesperson %(sp)s). Confirm to create another record.",
                        ref=d["name"], who=d["contact_name"], stage=d["stage"], sp=d["salesperson"]))
        leads = super().create(vals_list)
        for lead in leads:
            lead.message_post(body=_("Lead created."))
        return leads

    def write(self, vals):
        res = self._write_core(vals)
        if {"referrer_id", "commission_type", "commission_value"} & set(vals):
            self.filtered("project_id")._sync_commission()
        return res

    def _sync_commission(self):
        """Create / update the commission record once the lead has a project."""
        Comm = self.env["otm.referral.commission"].sudo()
        for lead in self:
            comm = Comm.search([("project_id", "=", lead.project_id.id)], limit=1)
            if not lead.referrer_id:
                if comm and not comm.payout_ids:
                    comm.unlink()
                continue
            vals = {"referrer_id": lead.referrer_id.id, "commission_type": lead.commission_type or "percent",
                    "commission_value": lead.commission_value}
            if comm:
                comm.write(vals)
            else:
                Comm.create(dict(vals, lead_id=lead.id, project_id=lead.project_id.id))

    def _write_core(self, vals):
        if "stage_id" in vals:
            new_stage = self.env["otm.pipeline.stage"].browse(vals["stage_id"])
            for rec in self:
                rec._check_stage_change(new_stage)
            if new_stage.code == "lost":
                vals.setdefault("quality", "lost")
            if new_stage.code == "confirmed":
                vals["quality"] = "won"
                vals.setdefault("confirmed_date", fields.Date.context_today(self))
        return super().write(vals)

    def _check_stage_change(self, new_stage):
        self.ensure_one()
        if new_stage.code == "confirmed" and not self.env.context.get("otm_from_acceptance"):
            if not self.quotation_ids.filtered(lambda q: q.state == "accepted"):
                raise UserError(_("A lead can only be Confirmed when a quotation has been accepted by the customer. "
                                  "Sending a quotation does not confirm a lead."))
        if self.stage_code == "confirmed" and new_stage.code != "confirmed" and not self.env.context.get("otm_force"):
            raise UserError(_("A confirmed lead cannot be moved back."))

    # ------------------------------------------------------------------ actions
    def action_set_stage(self, code):
        stage = self.env["otm.pipeline.stage"].search([("code", "=", code)], limit=1)
        if not stage:
            raise UserError(_("Unknown pipeline stage."))
        if code == "lost":
            raise UserError(_("Use 'Mark Lost' and provide a Lost Reason."))
        self.write({"stage_id": stage.id})
        return True

    def action_mark_lost(self, reason_id, note=False):
        if not reason_id:
            raise UserError(_("A Lost Reason is mandatory."))
        stage = self.env["otm.pipeline.stage"].search([("code", "=", "lost")], limit=1)
        self.write({"stage_id": stage.id, "lost_reason_id": reason_id, "lost_note": note, "quality": "lost"})
        return True

    def action_set_quality(self, quality):
        if quality not in dict(QUALITY):
            raise UserError(_("Invalid lead quality."))
        self.write({"quality": quality})
        return True

    def action_open_lost_wizard(self):
        return {"type": "ir.actions.act_window", "res_model": "otm.lead.lost.wizard", "view_mode": "form",
                "target": "new", "context": {"default_lead_id": self.id}}

    def action_new_quotation(self):
        self.ensure_one()
        if self.stage_code in ("new", "contacted", "requirement", "qualified"):
            raise UserError(_("Move the lead to 'Quotation Preparation' before creating a quotation."))
        if self.stage_code == "lost":
            raise UserError(_("Cannot quote a lost lead."))
        q = self.env["otm.quotation"].create_from_lead(self)
        return {"type": "ir.actions.act_window", "res_model": "otm.quotation", "res_id": q.id,
                "view_mode": "form", "target": "current"}

    def action_view_quotations(self):
        return {"type": "ir.actions.act_window", "name": _("Quotations"), "res_model": "otm.quotation",
                "view_mode": "list,form", "domain": [("lead_id", "=", self.id)],
                "context": {"default_lead_id": self.id}}

    def _ensure_partner(self):
        self.ensure_one()
        if not self.partner_id:
            self.partner_id = self.env["res.partner"].sudo().create({
                "name": self.company_name or self.contact_name,
                "is_company": bool(self.company_name),
                "phone": self.mobile, "email": self.email, "city": self.place,
                "country_id": self.country_id.id,
                "comment": _("Created from lead %s", self.name),
            })
            if self.company_name:
                self.env["res.partner"].sudo().create({
                    "name": self.contact_name, "parent_id": self.partner_id.id, "type": "contact",
                    "phone": self.mobile, "email": self.email})
        return self.partner_id

    def api_new_quotation(self):
        res = self.action_new_quotation()
        return {"id": res["res_id"]}
