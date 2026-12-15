import hmac
import json
import logging

from odoo import http
from odoo.exceptions import AccessDenied, UserError
from odoo.http import request

_logger = logging.getLogger(__name__)


class OtmPortalController(http.Controller):
    """JSON endpoint for the Next.js customer-portal BFF. Protected by a shared key (header X-Portal-Key)
    stored in the system parameter otm_crm.portal_key."""

    @http.route("/otm/portal/<string:action>", type="http", auth="public", methods=["POST"], csrf=False, save_session=False)
    def portal(self, action, **kw):
        def out(payload, status=200):
            return request.make_json_response(payload, status=status)
        key = request.env["ir.config_parameter"].sudo().get_param("otm_crm.portal_key") or ""
        sent = request.httprequest.headers.get("X-Portal-Key", "")
        if not key or not hmac.compare_digest(key, sent):
            return out({"ok": False, "error": "Forbidden"}, 403)
        try:
            body = json.loads(request.httprequest.get_data(as_text=True) or "{}")
        except ValueError:
            return out({"ok": False, "error": "Bad request"}, 400)
        try:
            data = request.env["otm.portal"].sudo().handle(action, body.get("token"), body.get("data"))
            return out({"ok": True, "data": data})
        except (AccessDenied, UserError) as e:
            request.env.cr.rollback()
            return out({"ok": False, "error": str(e.args[0] if e.args else e), "auth": isinstance(e, AccessDenied)}, 200)
        except Exception:
            _logger.exception("portal error")
            request.env.cr.rollback()
            return out({"ok": False, "error": "Something went wrong."}, 500)
