import base64
import json
import logging
import urllib.parse

from odoo import _, api, fields, models
from odoo.exceptions import UserError, ValidationError

_logger = logging.getLogger(__name__)

QSTATES = [("draft", "Draft"), ("submitted", "Submitted"), ("sent", "Sent"), ("viewed", "Viewed"),
           ("accepted", "Accepted"), ("rejected", "Rejected"), ("expired", "Expired"), ("revised", "Revised")]


class OtmQuotation(models.Model):
    _name = "otm.quotation"
    _description = "Quotation"
    _inherit = ["mail.thread", "mail.activity.mixin"]
    _order = "id desc"

    name = fields.Char(string="Quotation Number", default="New", copy=False, readonly=True, index=True)
    lead_id = fields.Many2one("otm.lead", string="Lead", required=True, ondelete="restrict", index=True, tracking=True)
    partner_id = fields.Many2one("res.partner", string="Customer", related="lead_id.partner_id", store=True)
    customer_name = fields.Char(related="lead_id.contact_name", string="Contact Name")
    customer_company = fields.Char(related="lead_id.company_name", string="Customer Company")
    customer_mobile = fields.Char(related="lead_id.mobile", string="Customer Mobile")
    customer_email = fields.Char(related="lead_id.email", string="Customer Email")
    user_id = fields.Many2one("res.users", string="Salesperson", default=lambda s: s.env.user, tracking=True)
    state = fields.Selection(QSTATES, default="draft", tracking=True, copy=False, index=True)
    quote_date = fields.Date(default=fields.Date.context_today)
    validity_date = fields.Date(string="Valid Until", tracking=True,
                                default=lambda s: fields.Date.add(fields.Date.context_today(s), days=15))
    line_ids = fields.One2many("otm.quotation.line", "quotation_id", string="Quotation Lines", copy=True)
    company_id = fields.Many2one("res.company", default=lambda s: s.env.company, index=True)
    currency_id = fields.Many2one("res.currency", related="company_id.currency_id", string="Currency")
    subtotal = fields.Monetary(compute="_compute_totals", store=True, currency_field="currency_id")
    discount_total = fields.Monetary(compute="_compute_totals", store=True, currency_field="currency_id")
    tax_total = fields.Monetary(compute="_compute_totals", store=True, currency_field="currency_id")
    total = fields.Monetary(string="Grand Total", compute="_compute_totals", store=True, currency_field="currency_id")
    payment_terms = fields.Text(string="Payment Terms",
                                default="As per the payment milestone schedule agreed on acceptance.")
    terms = fields.Html(string="Terms and Conditions", default=lambda s: s._default_terms())
    internal_notes = fields.Text()
    revision_no = fields.Integer(default=0, copy=False)
    parent_id = fields.Many2one("otm.quotation", string="Revised From", copy=False, readonly=True)
    revised_ids = fields.One2many("otm.quotation", "parent_id", string="Revisions")
    sent_date = fields.Datetime(copy=False, readonly=True)
    accepted_date = fields.Date(copy=False, readonly=True, tracking=True)
    communication_ids = fields.One2many("otm.quotation.comm", "quotation_id", string="Communication History")
    project_id = fields.Many2one("otm.project", copy=False, readonly=True)
    scope_summary = fields.Text(string="Scope of Work (overall)")
    include_gst = fields.Boolean(string="Include GST", default=True, tracking=True,
                                 help="Untick to issue the quotation without GST/tax.")

    @api.model
    def _default_terms(self):
        t = self.env["otm.terms.template"].search([("is_default", "=", True)], limit=1)
        return t.body if t else False

    @api.depends("line_ids.subtotal", "line_ids.discount_amount", "line_ids.tax_amount", "line_ids.gross")
    def _compute_totals(self):
        for q in self:
            gross = sum(q.line_ids.mapped("gross"))
            disc = sum(q.line_ids.mapped("discount_amount"))
            tax = sum(q.line_ids.mapped("tax_amount"))
            q.discount_total = disc
            q.subtotal = gross - disc
            q.tax_total = tax
            q.total = gross - disc + tax

    @api.model_create_multi
    def create(self, vals_list):
        for vals in vals_list:
            if not vals.get("name") or vals["name"] == "New":
                parent = self.browse(vals["parent_id"]) if vals.get("parent_id") else False
                if parent:
                    base = parent.name.split("-R")[0]
                    vals["name"] = "%s-R%d" % (base, (vals.get("revision_no") or parent.revision_no + 1))
                else:
                    vals["name"] = self.env["ir.sequence"].next_by_code("otm.quotation") or "New"
        return super().create(vals_list)

    @api.model
    def create_from_lead(self, lead):
        lines = []
        for p in lead.product_ids:
            lines.append((0, 0, {"product_id": p.id, "description": p.description or p.name,
                                 "quantity": 1.0, "unit_price": p.default_price}))
        return self.create({"lead_id": lead.id, "user_id": lead.user_id.id or self.env.uid, "line_ids": lines})

    def write(self, vals):
        locked = {"line_ids", "validity_date", "payment_terms", "terms", "scope_summary", "include_gst"}
        if locked & set(vals) and not self.env.context.get("otm_force"):
            for q in self:
                if q.state in ("accepted", "revised", "rejected", "expired"):
                    raise UserError(_("Quotation %s is %s and can no longer be edited. Create a revision instead.",
                                      q.name, q.state))
        res = super().write(vals)
        if "include_gst" in vals:
            for q in self:
                if not q.include_gst:
                    q.line_ids.with_context(otm_force=True).write({"tax_pct": 0.0})
                else:
                    q.line_ids.filtered(lambda l: not l.tax_pct).with_context(otm_force=True).write({"tax_pct": 18.0})
        return res

    def unlink(self):
        for q in self:
            if q.state not in ("draft",):
                raise UserError(_("Only draft quotations can be deleted."))
        return super().unlink()

    # ------------------------------------------------------------ state moves
    def _check_has_lines(self):
        for q in self:
            if not q.line_ids:
                raise UserError(_("Add at least one product or service line."))
            if q.total <= 0:
                raise UserError(_("The quotation total must be greater than zero."))

    def action_submit(self):
        self._check_has_lines()
        for q in self:
            if q.state != "draft":
                raise UserError(_("Only draft quotations can be submitted."))
            q.state = "submitted"
        return True

    def _mark_sent(self, channel, note=False):
        for q in self:
            q._check_has_lines()
            if q.state not in ("draft", "submitted", "sent", "viewed"):
                raise UserError(_("Quotation %s cannot be sent in state %s.", q.name, q.state))
            q.write({"state": "sent" if q.state in ("draft", "submitted") else q.state,
                     "sent_date": fields.Datetime.now()})
            self.env["otm.quotation.comm"].create({"quotation_id": q.id, "channel": channel, "note": note})
            lead = q.lead_id
            if lead.stage_code in ("new", "contacted", "requirement", "qualified", "quote_prep"):
                lead.write({"stage_id": self.env["otm.pipeline.stage"].search([("code", "=", "quote_sent")], limit=1).id})

    def action_mark_viewed(self):
        for q in self.filtered(lambda r: r.state == "sent"):
            q.state = "viewed"
        return True

    def _pdf_attachment(self):
        self.ensure_one()
        pdf, _t = self.env["ir.actions.report"]._render_qweb_pdf("otm_crm_project_management.action_report_quotation", self.ids)
        return self.env["ir.attachment"].create({
            "name": "%s.pdf" % self.name.replace("/", "-"), "type": "binary", "raw": pdf,
            "res_model": self._name, "res_id": self.id, "mimetype": "application/pdf"})

    def get_pdf_base64(self):
        self.ensure_one()
        pdf, _t = self.env["ir.actions.report"]._render_qweb_pdf("otm_crm_project_management.action_report_quotation", self.ids)
        self.env["otm.quotation.comm"].create({"quotation_id": self.id, "channel": "download", "note": _("PDF downloaded")})
        return {"filename": "%s.pdf" % self.name.replace("/", "-"), "data": base64.b64encode(pdf).decode()}

    def action_send_email(self, template_id=False):
        self.ensure_one()
        self._check_has_lines()
        if not self.customer_email:
            raise UserError(_("The lead has no email address."))
        template = self.env["mail.template"].browse(template_id) if template_id else \
            self.env.ref("otm_crm_project_management.mail_template_quotation")
        template.send_mail(self.id, force_send=True, email_values={"email_to": self.customer_email})
        self._mark_sent("email", _("Emailed to %s", self.customer_email))
        return True

    def action_send_whatsapp(self, template_id=False):
        """Send through the Meta WhatsApp Cloud API when configured, else return a wa.me click-to-chat link."""
        self.ensure_one()
        self._check_has_lines()
        icp = self.env["ir.config_parameter"].sudo()
        token, phone_id = icp.get_param("otm_crm_pm.wa_token"), icp.get_param("otm_crm_pm.wa_phone_id")
        tmpl = self.env["otm.whatsapp.template"].browse(template_id) if template_id else \
            self.env["otm.whatsapp.template"].search([], limit=1)
        digits = "".join(c for c in (self.customer_mobile or "") if c.isdigit())
        if not digits:
            raise UserError(_("The lead has no mobile number."))
        result = {"mode": "link"}
        if token and phone_id and tmpl:
            import requests
            att = self._pdf_attachment()
            payload = {"messaging_product": "whatsapp", "to": digits, "type": "template",
                       "template": {"name": tmpl.wa_template_name, "language": {"code": tmpl.language or "en"},
                                    "components": [{"type": "body", "parameters": [
                                        {"type": "text", "text": self.customer_name or ""},
                                        {"type": "text", "text": self.name},
                                        {"type": "text", "text": "%s %s" % (self.currency_id.name, self.total)}]}]}}
            try:
                r = requests.post("https://graph.facebook.com/v20.0/%s/messages" % phone_id, json=payload,
                                  headers={"Authorization": "Bearer %s" % token}, timeout=20)
                if r.status_code >= 300:
                    raise UserError(_("WhatsApp API error: %s", r.text[:300]))
                self._mark_sent("whatsapp", _("WhatsApp template '%s' sent to %s", tmpl.wa_template_name, digits))
                att.unlink()
                return {"mode": "api"}
            except requests.RequestException as e:
                raise UserError(_("WhatsApp API unreachable: %s", e))
        text = ((tmpl.body_preview if tmpl else "") or "Hello {customer}, please find quotation {quotation} for {amount}.")
        text = text.format(customer=self.customer_name or "", quotation=self.name,
                           amount="%s %s" % (self.currency_id.name, self.total))
        result["url"] = "https://wa.me/%s?text=%s" % (digits, urllib.parse.quote(text))
        self._mark_sent("whatsapp", _("WhatsApp chat link prepared for %s", digits))
        return result

    def action_resend(self):
        self.ensure_one()
        if self.state not in ("sent", "viewed"):
            raise UserError(_("Only sent quotations can be resent."))
        return self.action_send_email()

    def action_accept(self):
        self.ensure_one()
        if self.state not in ("sent", "viewed", "submitted"):
            raise UserError(_("Only a sent quotation can be accepted by the customer."))
        if self.validity_date and self.validity_date < fields.Date.context_today(self):
            raise UserError(_("This quotation has expired. Create a revision first."))
        self.write({"state": "accepted", "accepted_date": fields.Date.context_today(self)})
        lead = self.lead_id.with_context(otm_from_acceptance=True)
        lead.write({"stage_id": self.env["otm.pipeline.stage"].search([("code", "=", "confirmed")], limit=1).id})
        lead._ensure_partner()
        self.env["otm.quotation.comm"].create({"quotation_id": self.id, "channel": "note",
                                               "note": _("Accepted by customer on %s", self.accepted_date)})
        return True

    def action_reject(self):
        for q in self:
            if q.state not in ("sent", "viewed", "submitted"):
                raise UserError(_("Only a sent quotation can be rejected."))
            q.state = "rejected"
        return True

    def action_revise(self):
        self.ensure_one()
        if self.state in ("draft", "accepted"):
            raise UserError(_("A draft needs no revision, and an accepted quotation is final."))
        new = self.copy({"parent_id": self.id, "revision_no": self.revision_no + 1, "state": "draft",
                         "quote_date": fields.Date.context_today(self)})
        self.with_context(otm_force=True).state = "revised"
        return {"type": "ir.actions.act_window", "res_model": "otm.quotation", "res_id": new.id,
                "view_mode": "form", "target": "current"}

    def api_revise(self):
        res = self.action_revise()
        return {"id": res["res_id"]}

    def action_open_convert(self):
        self.ensure_one()
        return {"type": "ir.actions.act_window", "res_model": "otm.quotation.convert.wizard", "view_mode": "form",
                "target": "new", "context": {"default_quotation_id": self.id}}

    @api.model
    def _cron_expire(self):
        today = fields.Date.context_today(self)
        for q in self.search([("state", "in", ("sent", "viewed", "submitted")), ("validity_date", "<", today)]):
            q.with_context(otm_force=True).state = "expired"
            q.message_post(body=_("Quotation expired on %s.", q.validity_date))


class OtmQuotationLine(models.Model):
    _name = "otm.quotation.line"
    _description = "Quotation Line"
    _order = "sequence, id"

    quotation_id = fields.Many2one("otm.quotation", required=True, ondelete="cascade", index=True)
    sequence = fields.Integer(default=10)
    product_id = fields.Many2one("otm.product", string="Product / Service", required=True)
    description = fields.Text(string="Description")
    scope = fields.Text(string="Scope of Work")
    quantity = fields.Float(default=1.0)
    unit_price = fields.Monetary(currency_field="currency_id")
    discount = fields.Float(string="Discount (%)")
    tax_pct = fields.Float(string="Tax (%)", default=18.0)
    currency_id = fields.Many2one("res.currency", related="quotation_id.currency_id")
    gross = fields.Monetary(compute="_compute_amounts", store=True, currency_field="currency_id")
    discount_amount = fields.Monetary(compute="_compute_amounts", store=True, currency_field="currency_id")
    subtotal = fields.Monetary(compute="_compute_amounts", store=True, currency_field="currency_id")
    tax_amount = fields.Monetary(compute="_compute_amounts", store=True, currency_field="currency_id")
    total = fields.Monetary(string="Line Total", compute="_compute_amounts", store=True, currency_field="currency_id")

    @api.depends("quantity", "unit_price", "discount", "tax_pct", "quotation_id.include_gst")
    def _compute_amounts(self):
        for l in self:
            gross = l.quantity * l.unit_price
            disc = gross * (l.discount or 0.0) / 100.0
            net = gross - disc
            tax = net * (l.tax_pct or 0.0) / 100.0 if l.quotation_id.include_gst else 0.0
            l.gross, l.discount_amount, l.subtotal, l.tax_amount, l.total = gross, disc, net, tax, net + tax

    @api.constrains("quantity", "unit_price", "discount", "tax_pct")
    def _check_values(self):
        for l in self:
            if l.quantity <= 0 or l.unit_price < 0:
                raise ValidationError(_("Quantity must be positive and unit price cannot be negative."))
            if not 0 <= l.discount <= 100 or not 0 <= l.tax_pct <= 100:
                raise ValidationError(_("Discount and tax must be between 0 and 100 percent."))

    @api.onchange("product_id")
    def _onchange_product(self):
        if self.product_id:
            self.unit_price = self.product_id.default_price
            self.description = self.product_id.description or self.product_id.name


class OtmQuotationComm(models.Model):
    _name = "otm.quotation.comm"
    _description = "Quotation Communication"
    _order = "date desc, id desc"

    quotation_id = fields.Many2one("otm.quotation", required=True, ondelete="cascade", index=True)
    channel = fields.Selection([("email", "Email"), ("whatsapp", "WhatsApp"), ("download", "PDF Download"),
                                ("note", "Note")], required=True)
    date = fields.Datetime(default=fields.Datetime.now)
    user_id = fields.Many2one("res.users", default=lambda s: s.env.user)
    note = fields.Char()
