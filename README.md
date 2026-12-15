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
