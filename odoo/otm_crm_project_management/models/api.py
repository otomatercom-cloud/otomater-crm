import base64

from odoo import _, api, models
from odoo.exceptions import AccessError, UserError

READ_MODELS = {
    "otm.lead", "otm.product", "otm.quotation", "otm.quotation.line", "otm.quotation.comm", "otm.lead.activity",
    "otm.project", "otm.project.task", "otm.project.module", "otm.project.expense", "otm.project.activity",
    "otm.payment.template", "otm.payment.template.line", "otm.payment.milestone", "otm.payment.transaction",
    "otm.lead.source", "otm.lost.reason", "otm.pipeline.stage", "otm.project.stage", "otm.product.category",
    "otm.expense.category", "otm.module.category", "otm.department", "otm.terms.template",
    "otm.whatsapp.template", "otm.project.service", "otm.project.service.renewal", "otm.support.ticket", "otm.support.message", "otm.project.bug", "otm.service.request", "otm.service.collection", "otm.referrer", "otm.referral.commission", "otm.referral.payout", "res.partner", "res.users", "res.country", "mail.message",
}
WRITE_MODELS = READ_MODELS - {"otm.service.collection", "otm.project.activity", "res.partner", "res.users", "res.country", "mail.message"}
CALLS = {
    "otm.lead": {"action_set_stage", "action_mark_lost", "action_set_quality", "find_duplicates", "api_new_quotation"},
    "otm.quotation": {"action_submit", "action_send_email", "action_send_whatsapp", "get_pdf_base64", "action_resend",
                      "action_accept", "action_reject", "action_revise", "action_mark_viewed", "api_revise"},
    "otm.quotation.convert.wizard": {"api_convert"},
    "otm.project": {"action_move_stage", "action_override_stage", "action_set_payment_plan", "action_reset_portal_password", "action_set_portal_enabled", "action_qc_complete"},
    "otm.support.ticket": {"action_reply", "action_set_state"},
    "otm.service.request": {"action_submit", "action_approve", "action_reject", "action_cancel", "action_purchase", "action_handover", "action_add_collection"},
    "otm.project.bug": {"action_start", "action_mark_fixed", "action_verify", "action_reopen", "action_wontfix"},
    "otm.project.task": {"action_set_status"},
    "otm.project.module": {"action_set_status", "action_approve"},
    "otm.project.expense": {"action_submit", "action_approve", "action_reject", "action_mark_paid"},
    "otm.referral.commission": {"action_add_payout"},
    "otm.project.service": {"action_renew"},
    "otm.dashboard": {"get_data", "get_my_work"},
    "otm.report": {"list_reports", "run", "export_xlsx", "export_pdf"},
}
MAX_LIMIT = 200


class OtmApi(models.AbstractModel):
    """Single, whitelisted entry point used by the Next.js server layer. Everything runs as the logged-in
    user, so Odoo access rights and record rules always apply."""
    _name = "otm.api"
    _description = "Frontend API Gateway"

    @api.model
    def _model(self, name, write=False):
        allowed = WRITE_MODELS if write else READ_MODELS
        if name not in allowed:
            raise AccessError(_("Model not available through the API."))
        return self.env[name]

    @api.model
    def me(self):
        u = self.env.user
        groups = {g: u.has_group("otm_crm_project_management.group_otm_%s" % g)
                  for g in ("admin", "sales_manager", "sales_exec", "project_manager", "developer", "qc", "accountant", "viewer")}
        return {"id": u.id, "name": u.name, "login": u.login, "company": u.company_id.name,
                "currency": u.company_id.currency_id.symbol, "groups": groups,
                "companies": [{"id": c.id, "name": c.name} for c in u.company_ids],
                "accounting": "invoice_id" in self.env["otm.payment.milestone"]._fields}

    @api.model
    def api_search_read(self, model, domain=None, fields=None, offset=0, limit=40, order=None):
        M = self._model(model)
        limit = min(int(limit or 40), MAX_LIMIT)
        domain = domain or []
        total = M.search_count(domain)
        recs = M.search_read(domain, fields or ["display_name"], offset=int(offset or 0), limit=limit, order=order)
        return {"total": total, "records": recs, "offset": int(offset or 0), "limit": limit}

    @api.model
    def api_read(self, model, res_id, fields=None):
        rec = self._model(model).browse(int(res_id)).exists()
        if not rec:
            raise UserError(_("Record not found."))
        return rec.read(fields or None)[0]

    @api.model
    def api_create(self, model, vals, context=None):
        ctx = {k: v for k, v in (context or {}).items() if k == "otm_confirm_duplicate"}
        if model == "res.partner":  # quick-create a vendor/contact from a dropdown: name/phone/email only
            if not any(self.env.user.has_group("otm_crm_project_management.group_otm_" + g)
                       for g in ("admin", "accountant", "project_manager", "developer", "sales_manager")):
                raise AccessError(_("You are not allowed to create contacts."))
            vals = {k: v for k, v in (vals or {}).items() if k in ("name", "phone", "email")}
            if not (vals.get("name") or "").strip():
                raise UserError(_("Name is required."))
            return {"id": self.env["res.partner"].sudo().create(vals).id}
        rec = self._model(model, True).with_context(**ctx).create(vals)
        return {"id": rec.id}

    @api.model
    def api_write(self, model, res_id, vals):
        self._model(model, True).browse(int(res_id)).write(vals)
        return True

    @api.model
    def api_unlink(self, model, res_id):
        self._model(model, True).browse(int(res_id)).unlink()
        return True

    @api.model
    def api_name_search(self, model, term="", domain=None, limit=20):
        return self._model(model).name_search(term or "", domain=domain or [], limit=limit)

    @api.model
    def fields_meta(self, model):
        M = self._model(model)
        out = {}
        for n, f in M.fields_get(attributes=["string", "type", "selection", "relation", "required", "readonly"]).items():
            if n.startswith("message_") or n.startswith("activity_") or n in ("write_uid", "create_uid", "__last_update"):
                continue
            out[n] = f
        return out

    @api.model
    def call(self, model, res_id, method, args=None, kwargs=None):
        if method not in CALLS.get(model, set()):
            raise AccessError(_("Method not available through the API."))
        M = self.env[model]
        if res_id:
            M = M.browse(int(res_id)).exists()
            if not M:
                raise UserError(_("Record not found."))
        return getattr(M, method)(*(args or []), **(kwargs or {}))

    # ----- attachments
    @api.model
    def attach(self, model, res_id, filename, data):
        rec = self._model(model, True).browse(int(res_id)).exists()
        rec.check_access("write")
        if len(data) > 14_000_000:
            raise UserError(_("File too large (max 10 MB)."))
        att = self.env["ir.attachment"].create({"name": filename, "datas": data, "res_model": model, "res_id": rec.id})
        return {"id": att.id, "name": att.name}

    @api.model
    def attachments(self, model, res_id):
        rec = self._model(model).browse(int(res_id)).exists()
        rec.check_access("read")
        return self.env["ir.attachment"].search_read([("res_model", "=", model), ("res_id", "=", rec.id)],
                                                     ["name", "mimetype", "file_size", "create_date"])

    @api.model
    def attachment_data(self, att_id):
        att = self.env["ir.attachment"].browse(int(att_id)).exists()
        if att.res_model not in READ_MODELS or not att.res_id:
            raise AccessError(_("Not allowed."))
        self.env[att.res_model].browse(att.res_id).check_access("read")
        return {"filename": att.name, "mimetype": att.mimetype, "data": base64.b64encode(att.raw).decode()}
