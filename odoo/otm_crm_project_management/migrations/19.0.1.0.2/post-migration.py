from odoo import SUPERUSER_ID, api


def migrate(cr, version):
    """Implementation stage is now labelled Deployment."""
    env = api.Environment(cr, SUPERUSER_ID, {})
    env["otm.project.stage"].search([("code", "=", "implementation")]).write({"name": "Deployment"})
