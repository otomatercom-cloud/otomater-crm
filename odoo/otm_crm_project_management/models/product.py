from odoo import api, fields, models


class OtmProduct(models.Model):
    _name = "otm.product"
    _description = "Product / Service"
    _order = "name"

    name = fields.Char(string="Product Name", required=True, translate=True)
    code = fields.Char(string="Product Code", required=True, copy=False)
    description = fields.Text()
    category_id = fields.Many2one("otm.product.category", string="Category")
    company_id = fields.Many2one("res.company", default=lambda s: s.env.company)
    currency_id = fields.Many2one("res.currency", related="company_id.currency_id", string="Currency")
    default_price = fields.Monetary(string="Default Pricing", currency_field="currency_id")
    active = fields.Boolean(default=True)
    _code_uniq = models.Constraint("unique(code, company_id)", "Product code must be unique per company.")
