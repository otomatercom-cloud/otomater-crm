from odoo.exceptions import AccessError, UserError
from odoo.addons.account.tests.common import AccountTestInvoicingCommon
from odoo.tests import tagged

G = "otm_crm_project_management.group_otm_"


@tagged("post_install", "-at_install", "otm_crm_acc")
class TestAccountingBridge(AccountTestInvoicingCommon):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.env = cls.env(su=True)
        env = cls.env
        mk = lambda login, g: env["res.users"].with_context(no_reset_password=True).create({
            "name": login, "login": login, "group_ids": [(4, env.ref(G + g).id)]})
        cls.acc = mk("b_acc", "accountant")
        cls.sales = mk("b_sales", "sales_exec")
        lead = env["otm.lead"].create({"contact_name": "Bridge Cust", "mobile": "9555000111", "company_name": "Bridge Co",
                                       "product_ids": [(6, 0, env["otm.product"].search([], limit=2).ids)]})
        lead.action_set_stage("quote_prep")
        q = env["otm.quotation"].browse(lead.action_new_quotation()["res_id"])
        for l in q.line_ids:
            l.write({"unit_price": 33333.33, "tax_pct": 18.0, "discount": 10.0, "quantity": 1})
        q.action_submit()
        q.action_send_whatsapp()
        q.action_accept()
        tpl = env["otm.payment.template"].search([], order="sequence", limit=1)
        res = env["otm.quotation.convert.wizard"].api_convert({
            "quotation_id": q.id, "project_name": "Bridge Project", "payment_template_id": tpl.id})
        cls.project = env["otm.project"].browse(res["id"])
        cls.quote = q

    def _inv(self, m):
        return m.with_user(self.acc).action_create_invoice()

    def test_invoice_per_milestone_matches_expected(self):
        ms = self.project.milestone_ids.sorted("sequence")
        for m in ms:
            self._inv(m)
            inv = m.invoice_id
            self.assertEqual(inv.state, "posted")
            self.assertEqual(inv.move_type, "out_invoice")
            self.assertAlmostEqual(inv.amount_total, m.expected_amount, delta=0.02, msg=m.name)
            self.assertTrue(inv.amount_tax > 0)
        self.assertAlmostEqual(sum(ms.mapped("invoice_total")), self.project.project_value, delta=0.05)
        with self.assertRaises(UserError):
            self._inv(ms[0])
        with self.assertRaises(AccessError):
            ms[1].with_user(self.sales).action_create_invoice()

    def test_invoice_pdf_shows_paid_and_balance(self):
        ms = self.project.milestone_ids.sorted("sequence")
        m = ms[0]
        self._inv(m)
        self.env["otm.payment.transaction"].with_user(self.acc).create({
            "milestone_id": m.id, "amount": m.expected_amount / 2, "method": "bank", "reference": "UTR-HALF"})
        html, _fmt = self.env["ir.actions.report"]._render_qweb_html("account.account_invoices", m.invoice_id.ids)
        txt = html.decode() if isinstance(html, bytes) else html
        for word in ("PAYMENT SUMMARY", "BALANCE DUE", "PARTIALLY PAID", "PROJECT PAYMENT SCHEDULE", "this invoice"):
            self.assertIn(word, txt, word)

    def test_crm_payment_posts_to_accounting_and_reconciles(self):
        m = self.project.milestone_ids.sorted("sequence")[0]
        self._inv(m)
        inv = m.invoice_id
        tx = self.env["otm.payment.transaction"].with_user(self.acc).create({
            "milestone_id": m.id, "amount": m.expected_amount, "method": "bank", "reference": "UTR123"})
        self.assertTrue(tx.account_payment_id, "CRM payment must create an accounting payment")
        self.assertIn(tx.account_payment_id.state, ("in_process", "paid"))
        self.assertIn(inv.payment_state, ("paid", "in_payment"))
        self.assertAlmostEqual(inv.amount_residual, 0.0, delta=0.02)
        self.assertEqual(m.payment_status, "paid")
        self.assertEqual(len(m.transaction_ids), 1, "no duplicate CRM transaction from the sync hook")
        self.assertEqual(self.project.stage_code, "initiated")

    def test_accounting_payment_mirrors_into_crm_and_unreconcile(self):
        m = self.project.milestone_ids.sorted("sequence")[1]
        self._inv(m)
        inv = m.invoice_id
        half = round(inv.amount_total / 2, 2)
        reg = self.env["account.payment.register"].with_context(active_model="account.move", active_ids=inv.ids).create(
            {"amount": half, "payment_date": "2026-12-15"})
        pays = reg._create_payments()
        m.invalidate_recordset()
        self.assertEqual(len(m.transaction_ids), 1)
        self.assertEqual(m.transaction_ids.account_payment_id, pays)
        self.assertAlmostEqual(m.paid_amount, half, delta=0.01)
        self.assertEqual(m.payment_status, "partial")
        pays.move_id.line_ids.remove_move_reconcile()
        m.invalidate_recordset()
        self.assertFalse(m.transaction_ids, "unreconciled payment must disappear from CRM")
        self.assertEqual(m.paid_amount, 0.0)

    def test_dashboard_and_gateway(self):
        ms = self.project.milestone_ids.sorted("sequence")
        self._inv(ms[0])
        self.env["otm.payment.transaction"].with_user(self.acc).create({"milestone_id": ms[0].id, "amount": ms[0].expected_amount})
        d = self.env["otm.dashboard"].with_user(self.acc).get_data({})
        k = d["kpis"]
        self.assertTrue(k["accounting"])
        self.assertEqual(k["acc_invoice_count"], 1)
        self.assertAlmostEqual(k["acc_invoiced"], ms[0].invoice_id.amount_total, delta=0.01)
        self.assertAlmostEqual(k["acc_received"], ms[0].expected_amount, delta=0.05)
        self.assertAlmostEqual(k["acc_unbilled"], self.project.project_value - k["acc_invoiced"], delta=0.05)
        self.assertTrue(d["charts"]["invoice_status"])
        api = self.env["otm.api"].with_user(self.acc)
        self.assertTrue(api.me()["accounting"])
        r = api.call("otm.payment.milestone", ms[1].id, "action_create_invoice")
        self.assertTrue(r["id"])
        api.call("otm.payment.milestone", ms[1].id, "action_sync_accounting")
        self.assertIn("notifications", self.env["otm.dashboard"].with_user(self.acc).get_my_work())

    def test_cancel_invoice_then_edit_plan(self):
        ms = self.project.milestone_ids.sorted("sequence")
        m = ms[0]
        self._inv(m)
        inv = m.invoice_id
        with self.assertRaises(UserError):  # amount locked while invoiced
            self.project.with_user(self.acc).action_set_payment_plan(
                [{"id": m.id, "name": m.name, "amount": m.expected_amount - 10}] +
                [{"id": x.id, "name": x.name, "amount": x.expected_amount + (10 if x == ms[1] else 0)} for x in ms[1:]])
        with self.assertRaises(AccessError):
            m.with_user(self.sales).action_cancel_invoice()
        m.with_user(self.acc).action_cancel_invoice()
        self.assertEqual(inv.state, "cancel")
        self.assertFalse(m.invoice_id)
        # now the plan can change and the milestone can be invoiced again
        m.invalidate_recordset()
        plan = [{"id": m.id, "name": m.name, "amount": m.expected_amount - 10}] + \
               [{"id": x.id, "name": x.name, "amount": x.expected_amount + (10 if x == ms[1] else 0)} for x in ms[1:]]
        self.project.with_user(self.acc).action_set_payment_plan(plan)
        m.invalidate_recordset()
        self._inv(m)
        self.assertAlmostEqual(m.invoice_id.amount_total, m.expected_amount, delta=0.02)
        # a paid invoice cannot be cancelled
        self.env["otm.payment.transaction"].with_user(self.acc).create({"milestone_id": m.id, "amount": m.expected_amount})
        with self.assertRaises(UserError):
            m.with_user(self.acc).action_cancel_invoice()
