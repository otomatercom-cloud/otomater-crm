from odoo import fields, models

PIPELINE_CODES = [
    ("new", "New"), ("contacted", "Contacted"), ("requirement", "Requirement Discussion"),
    ("qualified", "Qualified"), ("quote_prep", "Quotation Preparation"), ("quote_sent", "Quotation Sent"),
    ("negotiation", "Negotiation"), ("confirmed", "Confirmed"), ("lost", "Lost"),
]
PROJECT_CODES = [
    ("awaiting_advance", "Awaiting Advance Payment"), ("initiated", "Project Initiated"),
    ("requirement", "Requirement Analysis"), ("development", "Development"),
    ("testing", "Internal Testing"), ("dev_done", "Development Completed"), ("qc_check", "QC Check"),
    ("awaiting_second", "Awaiting Second Payment"), ("implementation", "Deployment"),
    ("final_testing", "Final Testing"), ("completed", "Completed"),
    ("on_hold", "On Hold"), ("cancelled", "Cancelled"),
]
# stage order used by payment gates (on_hold / cancelled are exempt)
PROJECT_FLOW = [c for c, _n in PROJECT_CODES if c not in ("on_hold", "cancelled")]
GATE_CODES = [c for c in PROJECT_CODES if c[0] not in ("on_hold", "cancelled")]


class OtmLeadSource(models.Model):
    _name = "otm.lead.source"
    _description = "Lead Source"
    _order = "sequence, name"

    name = fields.Char(required=True, translate=True)
    sequence = fields.Integer(default=10)
    active = fields.Boolean(default=True)
    _name_uniq = models.Constraint("unique(name)", "Lead source name must be unique.")


class OtmLostReason(models.Model):
    _name = "otm.lost.reason"
    _description = "Lead Lost Reason"
    _order = "sequence, name"

    name = fields.Char(required=True, translate=True)
    sequence = fields.Integer(default=10)
    active = fields.Boolean(default=True)


class OtmPipelineStage(models.Model):
    _name = "otm.pipeline.stage"
    _description = "Sales Pipeline Stage"
    _order = "sequence, id"

    name = fields.Char(required=True, translate=True)
    code = fields.Selection(PIPELINE_CODES, required=True, string="Stage Code",
                            help="Technical code used by workflow rules. Name and order are free to change.")
    sequence = fields.Integer(default=10)
    fold = fields.Boolean(string="Folded in Kanban")
    _code_uniq = models.Constraint("unique(code)", "Each pipeline stage code can be used once.")


class OtmProjectStage(models.Model):
    _name = "otm.project.stage"
    _description = "Project Stage"
    _order = "sequence, id"

    name = fields.Char(required=True, translate=True)
    code = fields.Selection(PROJECT_CODES, required=True, string="Stage Code")
    sequence = fields.Integer(default=10)
    fold = fields.Boolean(string="Folded in Kanban")
    _code_uniq = models.Constraint("unique(code)", "Each project stage code can be used once.")


class OtmProductCategory(models.Model):
    _name = "otm.product.category"
    _description = "Product Category"
    _order = "name"

    name = fields.Char(required=True)
    _name_uniq = models.Constraint("unique(name)", "Category name must be unique.")


class OtmExpenseCategory(models.Model):
    _name = "otm.expense.category"
    _description = "Expense Category"
    _order = "name"

    name = fields.Char(required=True)
    active = fields.Boolean(default=True)
    _name_uniq = models.Constraint("unique(name)", "Expense category name must be unique.")


class OtmModuleCategory(models.Model):
    _name = "otm.module.category"
    _description = "Project Module Category"
    _order = "name"

    name = fields.Char(required=True)
    _name_uniq = models.Constraint("unique(name)", "Module category name must be unique.")


class OtmDepartment(models.Model):
    _name = "otm.department"
    _description = "Task Department"
    _order = "name"

    name = fields.Char(required=True)
    _name_uniq = models.Constraint("unique(name)", "Department name must be unique.")


class OtmTermsTemplate(models.Model):
    _name = "otm.terms.template"
    _description = "Quotation Terms Template"
    _order = "sequence, name"

    name = fields.Char(required=True)
    sequence = fields.Integer(default=10)
    body = fields.Html(string="Terms and Conditions", sanitize=True)
    is_default = fields.Boolean(string="Default")


class OtmWhatsappTemplate(models.Model):
    _name = "otm.whatsapp.template"
    _description = "WhatsApp Business Template"
    _order = "name"

    name = fields.Char(required=True)
    wa_template_name = fields.Char(string="Approved Template Name (Meta)", required=True)
    language = fields.Char(default="en")
    body_preview = fields.Text(string="Preview Text",
                               help="Use {customer}, {quotation}, {amount} as placeholders for the wa.me fallback message.")
    active = fields.Boolean(default=True)
