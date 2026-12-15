# Otomater CRM, Quotation & Project Management

Odoo 19 CE addon (`odoo/otm_crm_project_management`) + Next.js 15 PWA frontend (`web/`).
Odoo is the single source of truth; the browser never sees Odoo credentials (BFF pattern, httpOnly session cookie).

## Odoo deployment
```bash
sudo systemctl stop elysians
cp -r odoo/otm_crm_project_management <your-addons-path>/
<odoo-bin> -c <odoo.conf> -d <db> -i otm_crm_project_management --stop-after-init   # first install
# upgrade later: replace -i with -u
sudo systemctl start elysians
```
Extra Python dep: `xlsxwriter` (Excel export). Optional system params: `otm_crm_pm.hourly_cost`, `otm_crm_pm.wa_token`, `otm_crm_pm.wa_phone_id` (Settings screen).

## Frontend deployment
```bash
cd web && cp .env.example .env.local   # set ODOO_URL, ODOO_DB (COOKIE_SECURE=false only for plain http)
npm install && npm run build
pm2 start npm --name otm-crm -- start -- -p 3000   # or: pm2 restart otm-crm --update-env
```

## Roles
Viewer, Sales Executive, Sales Manager, Developer, Project Manager, Accountant, Admin (Odoo groups, privilege "Otomater CRM").
Payment-gated stages: each milestone's gate stage cannot be entered until it is fully paid; override needs PM/Admin + reason and is audit-logged.

## Android app (Capacitor)
`mobile/` is a native Android shell around the deployed frontend (camera/file upload for payment proofs works).
1. GitHub repo > Settings > Secrets and variables > Actions > **Variables** > add `CAP_SERVER_URL` = your HTTPS frontend URL (e.g. https://crm.otomater.com).
2. Actions tab > "Build Android APK" > Run workflow > download artifact `otomater-crm-apk` (app-debug.apk) and install on the phone.
Local build: `cd mobile && npm install && CAP_SERVER_URL=https://... npx cap sync android && cd android && ./gradlew assembleDebug`.

## Accounting bridge (`otm_crm_accounting`)
Depends on `account` (works with om_account_accountant). One invoice per payment milestone; payments recorded in CRM post to Accounting, payments registered in Accounting sync back (on reconcile + 30-min cron). Dashboard shows Invoiced / Received / Receivable / Overdue / Yet-to-invoice.
Optional system params: `otm_crm_acc.bank_journal_id`, `otm_crm_acc.cash_journal_id`, `otm_crm_acc.auto_post` (`0` = leave invoices draft).
Deploy: stop `elysians` -> copy both addons -> `-u otm_crm_project_management -i otm_crm_accounting` -> start `elysians` -> `cd web && npm install && npm run build && pm2 restart otm-crm --update-env`.

## Referral commission
Lead -> "Referred By" (pick or quick-create a referrer) + commission type (percentage of quotation total, or flat amount) + value. When the lead becomes a project a commission record is created. Commission is earned in proportion to what the customer has paid (customer pays 50% -> 50% of the commission is payable). Finance records payouts (cannot exceed earned). Web: Referrals & Commission page (agent-wise total / earned / paid / payable). Backend menu: Referrals. Update with `-u otm_crm_project_management`.

## Services & Renewals
Per project: VPS / domain / SSL / hosting etc. with configuration notes (no passwords), expiry date, renewal cycle and amount, notify-before days. Daily cron posts a notification (Odoo inbox + email to project manager, accountants, admins) at N days before (default 15), 7, 3, 1, 0 days and weekly after expiry; dashboard shows it too. "Renew" extends the expiry and keeps history. Web: Services & Renewals page + Services tab on a project. Needs outgoing mail configured in Odoo for emails.

## Customer portal & support
Every project gets a **Service Code** (`OTM-XXXXXX`). Staff set/reset the portal password on the project Overview tab (shown once, copy / WhatsApp share). Customers sign in at `https://<crm-domain>/portal/login` with code + password, see project status, payments, hosting/service expiry, and raise support tickets (with attachments). Staff handle tickets on **Support Tickets** (web) or Odoo > Support Tickets; new customer messages notify the assignee / project manager and appear on the dashboard.
Setup: Odoo creates the system parameter `otm_crm.portal_key` on install/update. Put its value in `web/.env.local` as `PORTAL_KEY=...` and rebuild/restart the web app. Existing projects receive service codes automatically on update; each needs a password set before the customer can log in. Lock-out: 5 wrong passwords = 15 min.
