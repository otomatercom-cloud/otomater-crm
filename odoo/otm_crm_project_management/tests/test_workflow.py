from odoo.exceptions import AccessDenied, AccessError, UserError, ValidationError
from odoo.service.model import call_kw
from odoo.tests import tagged
from odoo.tests.common import TransactionCase

G = "otm_crm_project_management.group_otm_"


@tagged("post_install", "-at_install", "otm_crm")
class TestOtmWorkflow(TransactionCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.Lead = cls.env["otm.lead"]
        cls.prod = cls.env["otm.product"].search([], limit=3)
        cls.stage = lambda self, c: self.env["otm.pipeline.stage"].search([("code", "=", c)], limit=1)

        def mkuser(login, grp):
            return cls.env["res.users"].with_context(no_reset_password=True).create({
                "name": login, "login": login, "group_ids": [(4, cls.env.ref(G + grp).id)]})
        cls.sales = mkuser("t_sales", "sales_exec")
        cls.pm = mkuser("t_pm", "project_manager")
        cls.dev = mkuser("t_dev", "developer")
        cls.acc = mkuser("t_acc", "accountant")

    def _lead(self, mobile="+91 98765 43210", **kw):
        vals = {"contact_name": "Rahul", "mobile": mobile, "company_name": "Acme", "email": "r@acme.test",
                "product_ids": [(6, 0, self.prod.ids)]}
        vals.update(kw)
        return self.Lead.create(vals)

    def _accepted_quotation(self, mobile="9000000001"):
        lead = self._lead(mobile=mobile)
        lead.action_set_stage("quote_prep")
        q = lead.action_new_quotation()
        q = self.env["otm.quotation"].browse(q["res_id"])
        for l in q.line_ids:
            l.write({"unit_price": 1000.0, "tax_pct": 0.0, "quantity": 1})
        self.assertEqual(q.total, 1000.0 * len(q.line_ids))
        return lead, q

    def _project(self, template_code=1, mobile="9000000001"):
        lead, q = self._accepted_quotation(mobile)
        q.action_submit()
        q.action_send_whatsapp()
        self.assertEqual(lead.stage_code, "quote_sent")
        self.assertNotEqual(lead.stage_code, "confirmed", "sending must not confirm")
        q.action_accept()
        self.assertEqual(lead.stage_code, "confirmed")
        tpl = self.env["otm.payment.template"].search([], order="sequence", limit=2)[template_code - 1]
        res = self.env["otm.quotation.convert.wizard"].api_convert({
            "quotation_id": q.id, "project_name": "Acme CRM", "payment_template_id": tpl.id,
            "manager_id": self.pm.id, "developer_ids": [(6, 0, [self.dev.id])]})
        return lead, q, self.env["otm.project"].browse(res["id"])

    # ---------------------------------------------------------------- leads
    def test_lead_duplicates_and_validation(self):
        l1 = self._lead()
        self.assertTrue(l1.name.startswith("LD/"))
        self.assertEqual(len(self.Lead.find_duplicates("098765 43210")), 1)
        with self.assertRaisesRegex(ValidationError, "DUPLICATE_MOBILE"):
            self._lead(contact_name="Other")
        l2 = self.Lead.with_context(otm_confirm_duplicate=True).create(
            {"contact_name": "Other", "mobile": "+91 98765 43210"})
        self.assertTrue(l2)
        with self.assertRaises(ValidationError):
            self.Lead.create({"contact_name": "x", "mobile": "12ab"})

    def test_confirmed_lead_quality_becomes_win(self):
        lead, q = self._accepted_quotation("9000000077")
        lead.action_set_quality("hot")
        q.action_submit()
        q.action_send_whatsapp()
        q.action_accept()
        self.assertEqual(lead.stage_code, "confirmed")
        self.assertEqual(lead.quality, "won")

    def test_lost_needs_reason_and_quality_separate(self):
        lead = self._lead(mobile="9000000002")
        lead.action_set_quality("hot")
        self.assertEqual(lead.stage_code, "new")
        with self.assertRaises(UserError):
            lead.action_mark_lost(False)
        with self.assertRaises(ValidationError):
            lead.write({"stage_id": self.stage("lost").id})
        lead.action_mark_lost(self.env["otm.lost.reason"].search([], limit=1).id)
        self.assertEqual(lead.stage_code, "lost")
        with self.assertRaises(UserError):
            lead.action_new_quotation()

    def test_cannot_confirm_without_acceptance_or_quote_too_early(self):
        lead = self._lead(mobile="9000000003")
        with self.assertRaises(UserError):
            lead.write({"stage_id": self.stage("confirmed").id})
        with self.assertRaises(UserError):
            lead.action_new_quotation()

    def test_sales_exec_sees_only_own_leads(self):
        mine = self.Lead.with_user(self.sales).create({"contact_name": "M", "mobile": "9111111111"})
        self._lead(mobile="9222222222", user_id=self.pm.id)
        visible = self.Lead.with_user(self.sales).search([])
        self.assertIn(mine, visible)
        self.assertNotIn("9222222222", visible.mapped("mobile"))

    # ----------------------------------------------------------- templates
    def test_payment_template_must_total_100(self):
        with self.assertRaises(ValidationError):
            self.env["otm.payment.template"].create({"name": "bad", "line_ids": [
                (0, 0, {"name": "a", "percentage": 60}), (0, 0, {"name": "b", "percentage": 30})]})
        ok = self.env["otm.payment.template"].create({"name": "ok", "line_ids": [
            (0, 0, {"name": "a", "percentage": 70}), (0, 0, {"name": "b", "percentage": 30})]})
        self.assertEqual(ok.total_percent, 100.0)

    # ------------------------------------------------------ full lifecycle
    def test_full_lifecycle_and_gating(self):
        lead, q, p = self._project(1)
        total = q.total
        self.assertEqual(p.project_value, total)
        self.assertEqual(p.stage_code, "awaiting_advance")
        ms = p.milestone_ids.sorted("sequence")
        self.assertEqual([m.percentage for m in ms], [50, 30, 20])
        self.assertAlmostEqual(sum(ms.mapped("expected_amount")), total, places=2)
        self.assertEqual(q.project_id, p)
        with self.assertRaises(UserError):
            q.action_open_convert() and self.env["otm.quotation.convert.wizard"].api_convert({
                "quotation_id": q.id, "project_name": "dup", "payment_template_id": p.payment_template_id.id})

        # development blocked before advance
        with self.assertRaises(UserError):
            p.action_move_stage("development")
        task = self.env["otm.project.task"].create({"name": "Build", "project_id": p.id, "user_id": self.dev.id})
        with self.assertRaises(UserError):
            task.action_set_status("in_progress")
        # RPC dispatch (what the browser/BFF does)
        with self.assertRaises(UserError):
            call_kw(self.env["otm.project"].with_user(self.pm), "action_move_stage", [[p.id], "development"], {})

        # partial advance does not unlock
        tx = self.env["otm.payment.transaction"]
        tx.with_user(self.acc).create({"milestone_id": ms[0].id, "amount": ms[0].expected_amount / 2})
        self.assertEqual(ms[0].payment_status, "partial")
        with self.assertRaises(UserError):
            p.action_move_stage("development")
        with self.assertRaises(ValidationError):
            tx.create({"milestone_id": ms[0].id, "amount": ms[0].expected_amount})  # overpay
        tx.create({"milestone_id": ms[0].id, "amount": ms[0].expected_amount / 2, "reference": "UTR1"})
        self.assertEqual(ms[0].payment_status, "paid")
        self.assertEqual(p.stage_code, "initiated")  # auto-advance
        self.assertAlmostEqual(p.amount_received, total * 0.5, places=2)

        # modules / tasks
        mod = self.env["otm.project.module"].create({"name": "Lead Management", "project_id": p.id})
        t2 = self.env["otm.project.task"].create({"name": "Dep", "project_id": p.id, "module_id": mod.id})
        task.dependency_ids = t2
        with self.assertRaises(UserError):
            task.action_set_status("in_progress")  # dependency not done
        t2.action_set_status("in_progress")
        t2.action_set_status("done")
        task.write({"actual_hours": 10})
        task.action_set_status("in_progress")
        task.action_set_status("done")
        self.assertEqual(p.progress, 100.0)
        self.assertEqual(mod.progress, 100.0)
        with self.assertRaises(ValidationError):
            t2.dependency_ids = t2

        # developer can't see payments/expenses
        with self.assertRaises(AccessError):
            self.env["otm.project.expense"].with_user(self.dev).search([])

        p.action_move_stage("development")
        mod.action_set_status("development")
        mod.action_set_status("testing")
        mod.write({"testing_status": "passed"})
        mod.action_set_status("completed")
        mod.with_user(self.pm).action_approve()
        self.assertEqual(mod.status, "approved")

        # external expense workflow + profit
        exp = self.env["otm.project.expense"].with_user(self.pm).create({
            "name": "WhatsApp API", "project_id": p.id, "amount": 100.0, "tax_amount": 18.0,
            "category_id": self.env["otm.expense.category"].search([], limit=1).id})
        exp.action_submit()
        with self.assertRaises(AccessError):
            exp.with_user(self.dev).action_approve()
        self.assertEqual(p.external_expense_total, 0.0)
        exp.with_user(self.acc).action_approve()
        exp.with_user(self.acc).action_mark_paid()
        self.assertEqual(p.external_expense_total, 118.0)
        self.assertAlmostEqual(p.estimated_profit, total - 118.0, places=2)
        self.assertAlmostEqual(p.actual_profit, total * 0.5 - 118.0, places=2)
        with self.assertRaises(UserError):
            exp.write({"amount": 5})

        # implementation requires 30% + 20%
        p.action_move_stage("testing")
        p.action_move_stage("dev_done")
        p.action_move_stage("awaiting_second")
        with self.assertRaises(UserError):
            p.action_move_stage("implementation")
        tx.create({"milestone_id": ms[1].id, "amount": ms[1].expected_amount})
        with self.assertRaises(UserError):
            p.action_move_stage("implementation")  # pre-implementation 20% still pending
        # override: needs role + reason + audit
        with self.assertRaises(AccessError):
            p.with_user(self.dev).action_override_stage("implementation", "urgent go-live approved")
        with self.assertRaises(UserError):
            p.with_user(self.pm).action_override_stage("implementation", "")
        p.with_user(self.pm).action_override_stage("implementation", "Client approved verbally")
        self.assertEqual(p.stage_code, "implementation")
        self.assertTrue(p.activity_log_ids.filtered(lambda a: a.kind == "override"))
        # final testing is gated by the pre-implementation payment too
        with self.assertRaises(UserError):
            p.action_move_stage("final_testing")
        tx.create({"milestone_id": ms[2].id, "amount": ms[2].expected_amount})
        p.action_move_stage("final_testing")
        # completion needs all tasks done
        open_task = self.env["otm.project.task"].create({"name": "Late task", "project_id": p.id})
        with self.assertRaises(UserError):
            p.action_move_stage("completed")
        open_task.action_set_status("in_progress")
        open_task.action_set_status("done")
        p.action_move_stage("completed")
        self.assertEqual(p.stage_code, "completed")
        self.assertAlmostEqual(p.amount_received, total, places=2)
        self.assertEqual(p.amount_pending, 0.0)
        # audit trail is immutable
        with self.assertRaises(UserError):
            p.activity_log_ids[0].write({"note": "x"})
        # direct write cannot bypass gating
        p2 = self._project(2, "9000000077")[2]
        with self.assertRaises(UserError):
            p2.write({"stage_id": p2._get_stage("development").id})

        # dashboard + reports against real records
        d = self.env["otm.dashboard"].get_data({})
        self.assertGreaterEqual(d["kpis"]["completed_projects"], 1)
        self.assertGreaterEqual(d["kpis"]["total_revenue"], total)
        self.assertTrue(d["charts"]["monthly_leads"])
        for code, _n in self.env["otm.report"].REPORTS:
            r = self.env["otm.report"].run(code, {})
            self.assertTrue(r["columns"], code)
        x = self.env["otm.report"].export_xlsx("profitability")
        self.assertTrue(x["data"])
        pdf = self.env["otm.report"].export_pdf("lead")
        self.assertTrue(pdf["data"])
        qp = q.get_pdf_base64()
        self.assertTrue(qp["data"])

    def test_qc_bug_workflow(self):
        lead, q, p = self._project(mobile="9000000088")
        qc = self.env["res.users"].with_context(no_reset_password=True).create({
            "name": "t_qc", "login": "t_qc", "group_ids": [(4, self.env.ref(G + "qc").id)]})
        p.write({"developer_ids": [(6, 0, [self.dev.id])], "manager_id": self.pm.id})
        first = p.milestone_ids.sorted("sequence")[0]
        self.env["otm.payment.transaction"].create({"milestone_id": first.id, "amount": first.expected_amount})
        p.with_user(self.pm).action_override_stage("qc_check", "start QC for test")
        self.assertEqual(p.stage_code, "qc_check")
        Bug = self.env["otm.project.bug"]
        bug = Bug.with_user(qc).create({"project_id": p.id, "title": "Login fails", "severity": "high"})
        self.assertTrue(bug.reference.startswith("BUG/"))
        self.assertEqual(bug.assigned_to, self.dev)
        self.assertEqual(p.open_bug_count, 1)
        with self.assertRaises(UserError):
            p.with_user(qc).action_qc_complete()
        with self.assertRaisesRegex(UserError, "QC is not complete"):
            p._check_stage_gate("awaiting_second")
        bug.with_user(self.dev).action_start()
        bug.with_user(self.dev).action_mark_fixed("fixed the redirect")
        with self.assertRaises(AccessError):
            bug.with_user(self.dev).action_verify()
        bug.with_user(qc).action_reopen("still failing on mobile")
        self.assertEqual(bug.state, "reopened")
        bug.with_user(self.dev).action_mark_fixed("really fixed")
        bug.with_user(qc).action_verify("ok")
        self.assertEqual(bug.state, "verified")
        self.assertEqual(p.open_bug_count, 0)
        expected = "awaiting_second" if p._blocking_milestones("implementation") else "implementation"
        res = p.with_user(qc).action_qc_complete()
        self.assertEqual(res, expected)
        self.assertEqual(p.stage_code, expected)

    def test_deployment_service_request_flow(self):
        lead, q, p = self._project(mobile="9000000099")
        p.write({"developer_ids": [(6, 0, [self.dev.id])], "manager_id": self.pm.id})
        admin = self.env["res.users"].with_context(no_reset_password=True).create({
            "name": "t_admin", "login": "t_admin", "group_ids": [(4, self.env.ref(G + "admin").id)]})
        Req = self.env["otm.service.request"]
        r = Req.with_user(self.dev).create({"project_id": p.id, "name": "Production VPS", "service_type": "vps",
                                            "estimated_cost": 6000.0})
        self.assertTrue(r.reference.startswith("SRQ/"))
        self.assertEqual(r.customer_charge, 6000.0)
        with self.assertRaises(AccessError):
            r.with_user(self.dev).action_approve()
        r.with_user(self.dev).action_submit()
        self.assertEqual(r.state, "pending")
        with self.assertRaises(AccessError):
            r.with_user(self.pm).action_approve()  # only management (admin) approves
        with self.assertRaises(UserError):
            r.with_user(admin).action_reject("")
        r.with_user(admin).action_approve()
        self.assertEqual(r.state, "approved")
        with self.assertRaises(AccessError):
            r.with_user(self.dev).action_purchase(6200.0)
        r.with_user(self.acc).action_purchase(6200.0, "INV-77")
        self.assertEqual(r.state, "purchased")
        self.assertTrue(r.expense_id.payment_status == "paid" and r.expense_id.total_amount == 6200.0)
        with self.assertRaises(UserError):
            r.with_user(self.dev).action_handover("root login given", False)  # expiry needed
        r.with_user(self.dev).action_handover("4vCPU/8GB Ubuntu", "2027-12-16", "yearly", 6200.0)
        self.assertEqual(r.state, "delivered")
        self.assertEqual(r.service_id.project_id, p)
        # customer money still to collect
        self.assertEqual(p.service_due, 6000.0)
        with self.assertRaises(AccessError):
            r.with_user(self.dev).action_add_collection(1000.0)
        with self.assertRaises(UserError):
            r.with_user(self.acc).action_add_collection(7000.0)
        r.with_user(self.acc).action_add_collection(2000.0, method="upi", reference="U1")
        self.assertEqual(r.customer_status, "partial")
        r.with_user(self.acc).action_add_collection(4000.0)
        self.assertEqual(r.customer_status, "paid")
        self.assertEqual(p.service_due, 0.0)

    def test_qc_approve_without_bugs_and_quote_without_gst(self):
        lead, q, p = self._project(mobile="9000000066")
        qc = self.env["res.users"].with_context(no_reset_password=True).create({
            "name": "t_qc2", "login": "t_qc2", "group_ids": [(4, self.env.ref(G + "qc").id)]})
        first = p.milestone_ids.sorted("sequence")[0]
        self.env["otm.payment.transaction"].create({"milestone_id": first.id, "amount": first.expected_amount})
        p.with_user(self.pm).action_override_stage("qc_check", "qc test")
        self.assertEqual(p.bug_count, 0)
        p.with_user(qc).action_qc_complete("Tested all flows, no issues")
        self.assertEqual(p.qc_approved_by, qc)
        self.assertEqual(p.qc_note, "Tested all flows, no issues")
        self.assertNotEqual(p.stage_code, "qc_check")
        # quotation without GST
        quote = q.copy()
        quote.line_ids.write({"tax_pct": 18.0})
        self.assertTrue(quote.tax_total > 0)
        quote.write({"include_gst": False})
        self.assertEqual(quote.tax_total, 0.0)
        self.assertEqual(quote.total, quote.subtotal)
        self.assertFalse(any(quote.line_ids.mapped("tax_pct")))
        quote.write({"include_gst": True})
        self.assertTrue(quote.tax_total > 0)

    def test_quick_create_vendor(self):
        Api = self.env["otm.api"]
        res = Api.with_user(self.acc).api_create("res.partner", {"name": "Hetzner", "phone": "1", "is_company": True, "user_ids": []})
        partner = self.env["res.partner"].browse(res["id"])
        self.assertEqual(partner.name, "Hetzner")
        self.assertFalse(partner.is_company)  # only name/phone/email accepted
        with self.assertRaises(UserError):
            Api.with_user(self.acc).api_create("res.partner", {"name": " "})

    def test_quotation_rules(self):
        lead, q = self._accepted_quotation()
        with self.assertRaises(UserError):
            q.action_accept()  # draft cannot be accepted
        q.action_submit()
        rev = self.env["otm.quotation"].browse(q.action_revise()["res_id"])
        self.assertEqual(q.state, "revised")
        self.assertTrue(rev.name.endswith("-R1"))
        with self.assertRaises(UserError):
            q.write({"payment_terms": "x"})
        with self.assertRaises(UserError):
            self.env["otm.quotation"].with_user(self.sales).browse(rev.id).unlink() if False else q.unlink()

    def test_api_gateway(self):
        api = self.env["otm.api"].with_user(self.pm)
        me = api.me()
        self.assertTrue(me["groups"]["project_manager"])
        r = api.api_search_read("otm.product", [], ["name", "code"], 0, 5)
        self.assertTrue(r["records"])
        with self.assertRaises(AccessError):
            api.api_search_read("ir.config_parameter", [], ["key"])
        with self.assertRaises(AccessError):
            api.call("otm.lead", False, "unlink")
        with self.assertRaises(AccessError):
            api.api_write("otm.project.activity", 1, {})
        res = call_kw(self.env["otm.api"].with_user(self.pm), "api_search_read", ["otm.lead", [], ["name"], 0, 5], {})
        self.assertIn("total", res)
        for m in ("otm.product", "res.country", "otm.lead.source", "res.users"):
            self.assertTrue(self.env["otm.api"].with_user(self.pm).api_name_search(m, "", []), m)
        self.assertTrue(self.env["otm.api"].with_user(self.pm).api_name_search("otm.product", "web", []))
        work = self.env["otm.dashboard"].with_user(self.pm).get_my_work()
        self.assertEqual(set(work), {"followups", "tasks", "notifications"})
        self.assertTrue(self.env["otm.api"].with_user(self.pm).call("otm.dashboard", False, "get_my_work"))

    def test_referral_commission(self):
        ref = self.env["otm.referrer"].create({"name": "Agent One", "phone": "9111111111"})
        lead, q = self._accepted_quotation(mobile="9000000077")
        lead.write({"referrer_id": ref.id, "commission_type": "percent", "commission_value": 10})
        q.action_submit()
        q.action_send_whatsapp()
        q.action_accept()
        tpl = self.env["otm.payment.template"].search([], order="sequence", limit=1)
        res = self.env["otm.quotation.convert.wizard"].api_convert({
            "quotation_id": q.id, "project_name": "Ref Proj", "payment_template_id": tpl.id,
            "manager_id": self.pm.id, "developer_ids": [(6, 0, [self.dev.id])]})
        project = self.env["otm.project"].browse(res["id"])
        comm = self.env["otm.referral.commission"].search([("project_id", "=", project.id)])
        self.assertEqual(len(comm), 1)
        self.assertAlmostEqual(comm.total_commission, project.project_value * 0.10, 2)
        self.assertEqual(comm.earned_amount, 0.0)
        self.assertEqual(comm.state, "pending")
        # customer pays the first milestone -> proportional commission is earned
        m = project.milestone_ids.sorted("sequence")[0]
        self.env["otm.payment.transaction"].create({"milestone_id": m.id, "amount": m.expected_amount})
        comm.invalidate_recordset()
        self.assertAlmostEqual(comm.earned_amount, comm.total_commission * m.expected_amount / project.project_value, 2)
        self.assertGreater(comm.payable_amount, 0)
        # cannot pay out more than earned
        with self.assertRaises(ValidationError):
            comm.action_add_payout(comm.earned_amount + 1)
        comm.action_add_payout(comm.earned_amount)
        self.assertEqual(comm.payable_amount, 0.0)
        self.assertAlmostEqual(ref.paid_amount, comm.earned_amount, 2)
        self.assertEqual(ref.lead_count, 1)
        # accountant can pay, sales exec cannot see commissions
        with self.assertRaises(AccessError):
            self.env["otm.referral.commission"].with_user(self.sales).search([])
        # switching to a flat rate on the lead updates the commission
        lead.write({"commission_type": "fixed", "commission_value": 5000})
        self.assertEqual(comm.total_commission, 5000.0)
        # the whole payment unlocks the whole commission
        for ms in project.milestone_ids:
            if ms.pending_amount:
                self.env["otm.payment.transaction"].create({"milestone_id": ms.id, "amount": ms.pending_amount})
        comm.invalidate_recordset()
        self.assertEqual(comm.earned_amount, 5000.0)
        # gateway exposes the new models to finance users
        api = self.env["otm.api"].with_user(self.acc)
        self.assertTrue(api.api_search_read("otm.referrer", [], ["name", "payable_amount"]))

    def test_edit_payment_plan(self):
        lead, q, project = self._project(mobile="9000000088")
        V = project.project_value
        ms = project.milestone_ids.sorted("sequence")
        first = ms[0]
        self.env["otm.payment.transaction"].create({"milestone_id": first.id, "amount": first.expected_amount / 2})
        with self.assertRaises(UserError):
            project.with_user(self.dev).action_set_payment_plan([{"name": "x", "amount": V}])
        # amounts must add up to the project value
        with self.assertRaises(UserError):
            project.with_user(self.acc).action_set_payment_plan([{"id": first.id, "name": "Adv", "amount": V - 1}])
        # cannot drop a milestone that already has a payment, nor go below what was paid
        with self.assertRaises(UserError):
            project.with_user(self.acc).action_set_payment_plan([{"name": "All", "amount": V}])
        with self.assertRaises(UserError):
            project.with_user(self.acc).action_set_payment_plan(
                [{"id": first.id, "name": "Adv", "amount": 1.0}] + [{"id": m.id, "name": m.name, "amount": m.expected_amount} for m in ms[1:]] +
                [{"name": "Rest", "amount": V - 1.0 - sum(ms[1:].mapped("expected_amount"))}])
        # valid: 3 irregular milestones, first keeps its payment
        a = round(V * 0.3, 2)
        b = round(V * 0.2, 2)
        plan = [{"id": first.id, "name": "Advance", "amount": a},
                {"name": "Extra installment", "amount": b, "due_date": "2027-01-10"},
                {"name": "Balance", "amount": V - a - b}]
        keep = ms[1:]
        # existing later milestones without payments may be removed
        project.with_user(self.acc).action_set_payment_plan(plan)
        project.invalidate_recordset()
        new = project.milestone_ids.sorted("sequence")
        self.assertEqual(len(new), 3)
        self.assertEqual(new[0].id, first.id)
        self.assertAlmostEqual(new[0].expected_amount, a, 2)
        self.assertAlmostEqual(sum(new.mapped("expected_amount")), V, 2)
        self.assertEqual(new[1].name, "Extra installment")
        self.assertFalse(keep.exists())

    def test_project_services_and_renewal(self):
        from datetime import timedelta
        from odoo import fields
        lead, q, project = self._project(mobile="9000000099")
        today = fields.Date.context_today(self.env["otm.project"])
        Svc = self.env["otm.project.service"]
        near = Svc.with_user(self.pm).create({"name": "Prod VPS", "project_id": project.id, "service_type": "vps",
                                              "expiry_date": today + timedelta(days=10), "renewal_amount": 6000,
                                              "configuration": "4 vCPU / 8GB, Mumbai", "notify_days": 15})
        far = Svc.create({"name": "Domain", "project_id": project.id, "service_type": "domain",
                          "expiry_date": today + timedelta(days=200), "renewal_cycle": "yearly"})
        gone = Svc.create({"name": "SSL", "project_id": project.id, "service_type": "ssl",
                           "expiry_date": today - timedelta(days=2)})
        self.assertEqual((near.state, far.state, gone.state), ("expiring", "active", "expired"))
        self.assertEqual(near.days_left, 10)
        Svc._cron_notify_expiry()
        self.assertEqual(near.last_notified, False)  # 10 days left is not a notification point
        self.assertTrue(gone.last_notified, "expired service must be notified")
        near.write({"expiry_date": today + timedelta(days=7)})
        near._compute_state()
        Svc._cron_notify_expiry()
        self.assertEqual(near.last_notified, today)
        notes = self.env["otm.dashboard"].with_user(self.pm).get_my_work()["notifications"]
        self.assertTrue(any("Prod VPS" in n["text"] for n in notes))
        # renew: extends by one cycle and keeps history
        old = near.expiry_date
        near.with_user(self.pm).action_renew(amount=6500)
        self.assertEqual(near.expiry_date, old + __import__("dateutil.relativedelta", fromlist=["x"]).relativedelta(years=1))
        self.assertEqual(near.renewal_amount, 6500)
        self.assertEqual(len(near.renewal_ids), 1)
        self.assertEqual(near.state, "active")
        with self.assertRaises(UserError):
            near.action_renew(new_expiry=today)
        with self.assertRaises(AccessError):
            Svc.with_user(self.dev).search([])
        self.assertTrue(self.env["otm.api"].with_user(self.acc).api_search_read("otm.project.service", [], ["name", "state", "days_left"]))

    def test_customer_portal_and_support(self):
        lead, q, project = self._project(mobile="9000000111")
        self.assertRegex(project.service_code, r"^OTM-[A-Z2-9]{6}$")
        portal = self.env["otm.portal"]
        portal._ensure_portal_key()
        with self.assertRaises(AccessDenied):  # no password yet
            portal.handle("login", None, {"code": project.service_code, "password": "x"})
        creds = project.with_user(self.pm).action_reset_portal_password()
        self.assertEqual(creds["service_code"], project.service_code)
        with self.assertRaises(UserError):
            project.with_user(self.dev).action_reset_portal_password()
        for _i in range(2):
            with self.assertRaises(AccessDenied):
                portal.handle("login", None, {"code": project.service_code, "password": "wrong"})
        r = portal.handle("login", None, {"code": project.service_code.lower(), "password": creds["password"]})
        token = r["token"]
        ov = portal.handle("overview", token, {})
        self.assertEqual(ov["project"]["service_code"], project.service_code)
        self.assertTrue(ov["milestones"])
        self.assertNotIn("configuration", str(ov))
        import base64
        t = portal.handle("ticket_create", token, {"subject": "Site down", "description": "500 error", "category": "technical",
                                                   "priority": "urgent", "files": [{"name": "shot.png", "data": base64.b64encode(b"PNGDATA").decode()}]})
        ticket = self.env["otm.support.ticket"].browse(t["id"])
        self.assertTrue(ticket.name.startswith("TKT/"))
        self.assertTrue(ticket.needs_reply)
        self.assertEqual(ticket.assignee_id, self.pm)
        det = portal.handle("ticket", token, {"id": ticket.id})
        self.assertEqual(det["messages"][0]["files"][0]["name"], "shot.png")
        att = portal.handle("attachment", token, {"id": det["messages"][0]["files"][0]["id"]})
        self.assertEqual(base64.b64decode(att["data"]), b"PNGDATA")
        # staff replies -> waiting for customer
        ticket.with_user(self.pm).action_reply("Looking into it")
        self.assertEqual(ticket.state, "waiting_customer")
        self.assertFalse(ticket.needs_reply)
        portal.handle("ticket_reply", token, {"id": ticket.id, "body": "Thanks, any update?"})
        self.assertEqual(ticket.state, "open")
        self.assertTrue(ticket.needs_reply)
        notes = self.env["otm.dashboard"].with_user(self.pm).get_my_work()["notifications"]
        self.assertTrue(any("support ticket" in n["text"] for n in notes))
        ticket.with_user(self.pm).action_reply("Fixed", state="resolved")
        # another project's data is unreachable
        other = self._project(mobile="9000000112")[2]
        creds2 = other.with_user(self.pm).action_reset_portal_password()
        tok2 = portal.handle("login", None, {"code": other.service_code, "password": creds2["password"]})["token"]
        with self.assertRaises(UserError):
            portal.handle("ticket", tok2, {"id": ticket.id})
        with self.assertRaises(UserError):
            portal.handle("attachment", tok2, {"id": det["messages"][0]["files"][0]["id"]})
        # password reset invalidates old sessions; forged / disabled tokens fail
        project.with_user(self.pm).action_reset_portal_password()
        with self.assertRaises(AccessDenied):
            portal.handle("overview", token, {})
        with self.assertRaises(AccessDenied):
            portal.handle("overview", token[:-3] + "abc", {})
        # staff can reach tickets via the gateway; sales exec cannot
        api = self.env["otm.api"].with_user(self.pm)
        self.assertTrue(api.api_search_read("otm.support.ticket", [], ["name", "state", "needs_reply"]))
        with self.assertRaises(AccessError):
            self.env["otm.support.ticket"].with_user(self.sales).search([])

    def test_payment_and_service_receipts(self):
        lead, q, p = self._project(mobile="9000000077")
        p.write({"developer_ids": [(6, 0, [self.dev.id])], "manager_id": self.pm.id})
        first = p.milestone_ids.sorted("sequence")[0]
        tx = self.env["otm.payment.transaction"].with_user(self.acc).create(
            {"milestone_id": first.id, "amount": first.expected_amount / 2, "method": "upi", "reference": "UTR-9"})
        res = tx.with_user(self.acc).get_receipt_pdf_base64()
        self.assertTrue(res["data"] and res["filename"].startswith("RCT-"))
        no = tx.receipt_no
        self.assertTrue(no.startswith("RCT/"))
        self.assertEqual(tx.with_user(self.acc).get_receipt_pdf_base64()["filename"], res["filename"])
        html, _f = self.env["ir.actions.report"]._render_qweb_html(
            "otm_crm_project_management.action_report_receipt_payment", tx.ids)
        txt = html.decode()
        for w in ("PAYMENT RECEIPT", no, "UTR-9", "Received so far", "Amount in words"):
            self.assertIn(w, txt, w)
        # service-charge receipt
        admin = self.env["res.users"].with_context(no_reset_password=True).create({
            "name": "t_admin2", "login": "t_admin2", "group_ids": [(4, self.env.ref(G + "admin").id)]})
        r = self.env["otm.service.request"].with_user(self.dev).create(
            {"project_id": p.id, "name": "VPS 8GB", "service_type": "vps", "estimated_cost": 1300.0})
        r.with_user(self.dev).action_submit()
        r.with_user(admin).action_approve()
        r.with_user(self.acc).action_add_collection(1300.0, False, "cash", "")
        col = r.collection_ids
        res2 = col.with_user(self.acc).get_receipt_pdf_base64()
        self.assertNotEqual(col.receipt_no, no)
        html2, _f = self.env["ir.actions.report"]._render_qweb_html(
            "otm_crm_project_management.action_report_receipt_service", col.ids)
        self.assertIn("Balance to collect", html2.decode())
        self.assertTrue(res2["data"])
        # access: a user without read rights on payments cannot print
        with self.assertRaises(AccessError):
            tx.with_user(self.sales).get_receipt_pdf_base64()
