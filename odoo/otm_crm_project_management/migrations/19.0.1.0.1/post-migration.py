def migrate(cr, version):
    """Confirmed leads are shown as Win."""
    cr.execute("UPDATE otm_lead SET quality = 'won' WHERE stage_code = 'confirmed' AND quality != 'won'")
