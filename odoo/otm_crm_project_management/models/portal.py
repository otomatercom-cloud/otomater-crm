import base64
import hashlib
import hmac
import mimetypes
import re
import time
from datetime import timedelta

from werkzeug.security import check_password_hash, generate_password_hash

from odoo import _, api, fields, models
from odoo.exceptions import AccessDenied, UserError
from odoo.modules import module

TOKEN_TTL = 7 * 24 * 3600
MAX_FILES, MAX_FILE_BYTES = 4, 8 * 1024 * 1024
LOCK_AFTER, LOCK_MINUTES = 5, 15
OPEN_STATES = ("open", "in_progress", "waiting_customer")


class OtmPortal(models.AbstractModel):
    """Customer portal API. Reached only through the Next.js BFF, which proves itself with a shared key
    (controllers/portal.py). Every call runs as sudo but is scoped to the single project in the signed token."""
    _name = "otm.portal"
    _description = "Customer Portal API"

    @api.model
    def _ensure_portal_key(self):
        import secrets
        ICP = self.env["ir.config_parameter"].sudo()
        if not ICP.get_param("otm_crm.portal_key"):
            ICP.set_param("otm_crm.portal_key", secrets.token_urlsafe(32))

    # ---------------------------------------------------------------- tokens
    @api.model
    def _secret(self):
        ICP = self.env["ir.config_parameter"].sudo()
        return (ICP.get_param("otm_crm.portal_key") or "") + (ICP.get_param("database.secret") or "")

    @api.model
    def _stamp(self, project):
        return hashlib.sha256((project.portal_pw_hash or "").encode()).hexdigest()[:10]

    @api.model
    def _make_token(self, project):
        payload = "%d.%d.%s" % (project.id, int(time.time()) + TOKEN_TTL, self._stamp(project))
        sig = hmac.new(self._secret().encode(), payload.encode(), hashlib.sha256).hexdigest()
        return payload + "." + sig

    @api.model
    def _project_from_token(self, token):
        try:
            pid, exp, stamp, sig = (token or "").split(".")
            payload = "%s.%s.%s" % (pid, exp, stamp)
            good = hmac.new(self._secret().encode(), payload.encode(), hashlib.sha256).hexdigest()
            if not hmac.compare_digest(good, sig) or int(exp) < time.time():
                raise ValueError
            project = self.env["otm.project"].sudo().browse(int(pid)).exists()
        except Exception:
            raise AccessDenied(_("Please sign in again."))
        if not project or not project.portal_enabled or stamp != self._stamp(project):
            raise AccessDenied(_("Please sign in again."))
        return project

    # ---------------------------------------------------------------- dispatcher
    @api.model
    def handle(self, action, token, data):
        data = data or {}
        if action == "login":
            return self._login(data.get("code"), data.get("password"))
        fn = getattr(self, "_a_" + action, None)
        if not fn:
            raise UserError(_("Unknown request."))
        return fn(self._project_from_token(token), data)

    @api.model
    def _login(self, code, password):
        generic = _("Invalid service code or password.")
        code = (code or "").strip().upper()
        project = self.env["otm.project"].sudo().search([("service_code", "=", code)], limit=1) if code else False
        if not project or not project.portal_enabled or not project.portal_pw_hash:
            raise AccessDenied(generic)
        now = fields.Datetime.now()
        if project.portal_locked_until and project.portal_locked_until > now:
            raise AccessDenied(_("Too many attempts. Try again in a few minutes."))
        if not check_password_hash(project.portal_pw_hash, password or ""):
            fails = project.portal_fails + 1
            vals = {"portal_fails": fails}
            if fails >= LOCK_AFTER:
                vals.update(portal_fails=0, portal_locked_until=now + timedelta(minutes=LOCK_MINUTES))
            project.write(vals)
            if not module.current_test:
                self.env.cr.commit()  # keep the counter even though we raise
            raise AccessDenied(generic)
        project.write({"portal_fails": 0, "portal_locked_until": False, "portal_last_login": now})
        return {"token": self._make_token(project), "project": project.name}

    # ---------------------------------------------------------------- views
    @api.model
    def _a_overview(self, project, data):
        cur = project.currency_id
        milestones = [{"name": m.name, "expected": m.expected_amount, "paid": m.paid_amount, "pending": m.pending_amount,
                       "due_date": m.due_date and str(m.due_date), "status": m.payment_status}
                      for m in project.milestone_ids.sorted("sequence")]
        services = [{"name": s.name, "type": dict(s._fields["service_type"].selection).get(s.service_type),
                     "provider": s.provider or "", "expiry_date": s.expiry_date and str(s.expiry_date),
                     "days_left": s.days_left, "state": s.state, "renewal_amount": s.renewal_amount}
                    for s in project.env["otm.project.service"].sudo().search([("project_id", "=", project.id), ("closed", "=", False)])]
        return {
            "project": {"name": project.name, "reference": project.reference, "service_code": project.service_code,
                        "customer": project.partner_id.name or "", "stage": project.stage_id.name,
                        "stage_code": project.stage_code, "progress": project.progress,
                        "manager": project.manager_id.name or "", "start_date": project.start_date and str(project.start_date),
                        "expected_end_date": project.expected_end_date and str(project.expected_end_date)},
            "currency": cur.symbol or cur.name, "project_value": project.project_value,
            "received": project.amount_received, "pending": project.amount_pending,
            "milestones": milestones, "services": services,
            "open_tickets": self.env["otm.support.ticket"].sudo().search_count(
                [("project_id", "=", project.id), ("state", "in", OPEN_STATES)]),
        }

    @api.model
    def _ticket_row(self, t):
        return {"id": t.id, "number": t.name, "subject": t.subject, "category": dict(t._fields["category"].selection)[t.category],
                "priority": t.priority, "state": t.state, "state_label": dict(t._fields["state"].selection)[t.state],
                "last_activity": str(t.last_activity), "created": str(t.create_date)}

    @api.model
    def _a_tickets(self, project, data):
        ts = self.env["otm.support.ticket"].sudo().search([("project_id", "=", project.id)], limit=100)
        return [self._ticket_row(t) for t in ts]

    @api.model
    def _own_ticket(self, project, tid):
        t = self.env["otm.support.ticket"].sudo().browse(int(tid or 0)).exists()
        if not t or t.project_id != project:
            raise UserError(_("Ticket not found."))
        return t

    @api.model
    def _a_ticket(self, project, data):
        t = self._own_ticket(project, data.get("id"))
        row = self._ticket_row(t)
        row["description"] = t.description or ""
        row["messages"] = [{"id": m.id, "who": m.author_name, "staff": m.author_type == "staff", "body": m.body,
                            "date": str(m.date), "files": [{"id": a.id, "name": a.name, "size": a.file_size} for a in m.attachment_ids]}
                           for m in t.conversation_ids]
        return row

    @api.model
    def _save_files(self, files):
        out = self.env["ir.attachment"].sudo()
        files = files or []
        if len(files) > MAX_FILES:
            raise UserError(_("You can attach up to %s files at a time.", MAX_FILES))
        for f in files:
            name = re.sub(r"[^\w.\- ]", "_", (f.get("name") or "file"))[:100]
            try:
                raw = base64.b64decode(f.get("data") or "", validate=True)
            except Exception:
                raise UserError(_("Invalid attachment."))
            if len(raw) > MAX_FILE_BYTES:
                raise UserError(_("'%s' is larger than 8 MB.", name))
            out |= self.env["ir.attachment"].sudo().create({
                "name": name, "raw": raw, "mimetype": mimetypes.guess_type(name)[0] or "application/octet-stream",
                "res_model": "otm.support.message", "res_id": 0})
        return out

    @api.model
    def _a_ticket_create(self, project, data):
        subject = (data.get("subject") or "").strip()
        if not subject or not (data.get("description") or "").strip():
            raise UserError(_("Please give a subject and describe the problem."))
        cat = data.get("category") if data.get("category") in dict(self.env["otm.support.ticket"]._fields["category"].selection) else "technical"
        prio = data.get("priority") if data.get("priority") in ("low", "normal", "high", "urgent") else "normal"
        t = self.env["otm.support.ticket"].sudo().create({
            "project_id": project.id, "subject": subject[:200], "description": data["description"].strip()[:8000],
            "category": cat, "priority": prio, "from_portal": True})
        files = self._save_files(data.get("files"))
        if files:
            first = t.conversation_ids[:1]
            first.write({"attachment_ids": [(6, 0, files.ids)]})
            files.write({"res_id": first.id})
        return {"id": t.id, "number": t.name}

    @api.model
    def _a_ticket_reply(self, project, data):
        t = self._own_ticket(project, data.get("id"))
        body = (data.get("body") or "").strip()
        if not body:
            raise UserError(_("Write your message first."))
        if t.state == "closed":
            raise UserError(_("This ticket is closed. Please raise a new ticket."))
        files = self._save_files(data.get("files"))
        self.env["otm.support.message"].sudo().create({
            "ticket_id": t.id, "author_type": "customer", "body": body[:8000], "attachment_ids": [(6, 0, files.ids)]})
        t._touch(state="open", closed_date=False)
        t._notify_staff(_("Customer replied on %s", t.name))
        return True

    @api.model
    def _a_attachment(self, project, data):
        att = self.env["ir.attachment"].sudo().browse(int(data.get("id") or 0)).exists()
        msg = self.env["otm.support.message"].sudo().browse(att.res_id).exists() if att.res_model == "otm.support.message" else False
        if not msg or msg.ticket_id.project_id != project:
            raise UserError(_("File not found."))
        return {"name": att.name, "mimetype": att.mimetype, "data": base64.b64encode(att.raw).decode()}

    @api.model
    def _a_change_password(self, project, data):
        new = data.get("new_password") or ""
        if not check_password_hash(project.portal_pw_hash or "", data.get("old_password") or ""):
            raise UserError(_("Current password is wrong."))
        if len(new) < 8:
            raise UserError(_("New password must be at least 8 characters."))
        project.write({"portal_pw_hash": generate_password_hash(new)})
        return {"token": self._make_token(project)}
