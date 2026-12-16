import type { Col } from "@/components/datalist";
import type { FieldDef } from "@/components/fields";
import { MILESTONE_KINDS, GATE_STAGES, QUALITY, QSTATE, TASK_STATUS, MODULE_STATUS, TEST_STATUS, PRIORITY, ACTIVITY_KINDS, METHODS, toMap } from "@/lib/constants";

export const leadFields = (): FieldDef[] => [
  { name: "contact_name", label: "Contact Person Name", type: "char", required: true },
  { name: "mobile", label: "Mobile Number", type: "tel", required: true },
  { name: "email", label: "Email Address", type: "email" },
  { name: "company_name", label: "Company Name", type: "char" },
  { name: "place", label: "Place / Location", type: "char" },
  { name: "country_id", label: "Country", type: "m2o", relation: "res.country" },
  { name: "source_id", label: "Lead Source", type: "m2o", relation: "otm.lead.source" },
  { name: "user_id", label: "Assigned Salesperson", type: "m2o", relation: "res.users" },
  { name: "referrer_id", label: "Referred By (commission agent)", type: "m2o", relation: "otm.referrer", quickCreate: true },
  { name: "commission_type", label: "Commission Type", type: "select", options: [["percent", "Percentage of quotation total"], ["fixed", "Flat amount"]] },
  { name: "commission_value", label: "Commission Rate (%) / Amount", type: "float" },
  { name: "lead_date", label: "Lead Created Date", type: "date" },
  { name: "quality", label: "Lead Quality", type: "select", options: QUALITY },
  { name: "product_ids", label: "Products / Services", type: "m2m", relation: "otm.product", span: 2 },
  { name: "notes", label: "Notes / Requirements", type: "text", span: 2 },
];
export const leadCols: Col[] = [
  { key: "name", label: "Reference" }, { key: "contact_name", label: "Contact" }, { key: "company_name", label: "Company" },
  { key: "mobile", label: "Mobile" }, { key: "quality", label: "Quality", type: "badge", selection: toMap(QUALITY) },
  { key: "stage_id", label: "Pipeline", type: "m2o" }, { key: "user_id", label: "Salesperson", type: "m2o", mobile: false },
  { key: "next_followup_date", label: "Follow-up", type: "date" },
];

export const productFields: FieldDef[] = [
  { name: "name", label: "Product Name", type: "char", required: true },
  { name: "code", label: "Product Code", type: "char", required: true },
  { name: "category_id", label: "Category", type: "m2o", relation: "otm.product.category" },
  { name: "default_price", label: "Default Pricing", type: "float" },
  { name: "active", label: "Active", type: "bool" },
  { name: "description", label: "Description", type: "text", span: 2 },
];
export const productCols: Col[] = [
  { key: "code", label: "Code" }, { key: "name", label: "Name" }, { key: "category_id", label: "Category", type: "m2o" },
  { key: "default_price", label: "Default Price", type: "money" }, { key: "active", label: "Active", type: "bool" },
];

export const taskFields: FieldDef[] = [
  { name: "name", label: "Task Name", type: "char", required: true },
  { name: "project_id", label: "Project", type: "m2o", relation: "otm.project", required: true },
  { name: "module_id", label: "Project Module", type: "m2o", relation: "otm.project.module" },
  { name: "user_id", label: "Assigned Employee", type: "m2o", relation: "res.users" },
  { name: "department_id", label: "Department", type: "m2o", relation: "otm.department" },
  { name: "priority", label: "Priority", type: "select", options: PRIORITY },
  { name: "start_date", label: "Start Date", type: "date" },
  { name: "deadline", label: "Deadline", type: "date" },
  { name: "estimated_hours", label: "Estimated Hours", type: "float" },
  { name: "actual_hours", label: "Actual Hours", type: "float" },
  { name: "weight", label: "Weight", type: "float" },
  { name: "progress", label: "Progress %", type: "float" },
  { name: "status", label: "Task Status", type: "select", options: TASK_STATUS },
  { name: "dependency_ids", label: "Depends On", type: "m2m", relation: "otm.project.task", span: 2 },
  { name: "description", label: "Description", type: "text", span: 2 },
];
export const taskCols: Col[] = [
  { key: "reference", label: "Task" }, { key: "name", label: "Name" }, { key: "project_id", label: "Project", type: "m2o" },
  { key: "user_id", label: "Assigned", type: "m2o" }, { key: "deadline", label: "Deadline", type: "date" },
  { key: "status", label: "Status", type: "badge", selection: toMap(TASK_STATUS) }, { key: "progress", label: "Progress", type: "progress" },
];

export const moduleFields: FieldDef[] = [
  { name: "name", label: "Module Name", type: "char", required: true },
  { name: "project_id", label: "Project", type: "m2o", relation: "otm.project", required: true },
  { name: "category_id", label: "Category", type: "m2o", relation: "otm.module.category" },
  { name: "developer_id", label: "Assigned Developer", type: "m2o", relation: "res.users" },
  { name: "start_date", label: "Start Date", type: "date" },
  { name: "expected_end_date", label: "Expected Completion", type: "date" },
  { name: "status", label: "Module Status", type: "select", options: MODULE_STATUS },
  { name: "testing_status", label: "Testing Status", type: "select", options: TEST_STATUS },
  { name: "manual_progress", label: "Manual Progress % (when no tasks)", type: "float" },
  { name: "description", label: "Description", type: "text", span: 2 },
];
export const moduleCols: Col[] = [
  { key: "project_id", label: "Project", type: "m2o" }, { key: "name", label: "Module" }, { key: "developer_id", label: "Developer", type: "m2o" },
  { key: "status", label: "Status", type: "badge", selection: toMap(MODULE_STATUS) }, { key: "progress", label: "Progress", type: "progress" },
  { key: "testing_status", label: "Testing", type: "badge", selection: toMap(TEST_STATUS) }, { key: "approval_status", label: "Approval", type: "badge" },
];

export const expenseFields: FieldDef[] = [
  { name: "name", label: "Purchase / Service Name", type: "char", required: true },
  { name: "project_id", label: "Project", type: "m2o", relation: "otm.project", required: true },
  { name: "category_id", label: "Expense Category", type: "m2o", relation: "otm.expense.category", required: true },
  { name: "vendor_id", label: "Vendor", type: "m2o", relation: "res.partner" },
  { name: "purchase_date", label: "Purchase Date", type: "date", required: true },
  { name: "amount", label: "Amount", type: "float", required: true },
  { name: "tax_amount", label: "Tax", type: "float" },
  { name: "user_id", label: "Assigned Employee", type: "m2o", relation: "res.users" },
  { name: "description", label: "Description", type: "text", span: 2 },
  { name: "notes", label: "Notes", type: "text", span: 2 },
];
export const expenseCols: Col[] = [
  { key: "purchase_date", label: "Date", type: "date" }, { key: "project_id", label: "Project", type: "m2o" },
  { key: "category_id", label: "Category", type: "m2o" }, { key: "name", label: "Purchase" }, { key: "vendor_id", label: "Vendor", type: "m2o" },
  { key: "total_amount", label: "Total", type: "money" }, { key: "approval_status", label: "Approval", type: "badge" }, { key: "payment_status", label: "Payment", type: "badge" },
];

export const milestoneCols: Col[] = [
  { key: "project_id", label: "Project", type: "m2o" }, { key: "name", label: "Milestone" }, { key: "percentage", label: "%", type: "num" },
  { key: "expected_amount", label: "Expected", type: "money" }, { key: "paid_amount", label: "Paid", type: "money" },
  { key: "pending_amount", label: "Pending", type: "money" }, { key: "due_date", label: "Due", type: "date" }, { key: "payment_status", label: "Status", type: "badge" },
];
export const txCols: Col[] = [
  { key: "date", label: "Date", type: "date" }, { key: "project_id", label: "Project", type: "m2o" }, { key: "milestone_id", label: "Milestone", type: "m2o" },
  { key: "amount", label: "Amount", type: "money" }, { key: "method", label: "Method", type: "badge", selection: toMap(METHODS) }, { key: "reference", label: "Reference" },
];
export const activityFields: FieldDef[] = [
  { name: "kind", label: "Type", type: "select", options: ACTIVITY_KINDS, required: true },
  { name: "summary", label: "Summary", type: "char", required: true },
  { name: "details", label: "Details", type: "text", span: 2 },
  { name: "followup_date", label: "Next Follow-up Date", type: "date" },
];
export { MILESTONE_KINDS, GATE_STAGES, QSTATE };

// Configuration screens (generic lists)
export const configEntities: { key: string; title: string; model: string; fields: FieldDef[]; cols: Col[] }[] = [
  { key: "lead-sources", title: "Lead Sources", model: "otm.lead.source", fields: [{ name: "name", label: "Name", type: "char", required: true }, { name: "sequence", label: "Sequence", type: "int" }, { name: "active", label: "Active", type: "bool" }], cols: [{ key: "name", label: "Name" }, { key: "sequence", label: "Seq", type: "num" }, { key: "active", label: "Active", type: "bool" }] },
  { key: "lost-reasons", title: "Lost Reasons", model: "otm.lost.reason", fields: [{ name: "name", label: "Name", type: "char", required: true }, { name: "sequence", label: "Sequence", type: "int" }], cols: [{ key: "name", label: "Name" }, { key: "sequence", label: "Seq", type: "num" }] },
  { key: "pipeline", title: "Sales Pipeline Stages", model: "otm.pipeline.stage", fields: [{ name: "name", label: "Name", type: "char", required: true }, { name: "sequence", label: "Sequence", type: "int" }, { name: "fold", label: "Folded in Kanban", type: "bool" }], cols: [{ key: "name", label: "Name" }, { key: "code", label: "Code" }, { key: "sequence", label: "Seq", type: "num" }] },
  { key: "project-stages", title: "Project Stages", model: "otm.project.stage", fields: [{ name: "name", label: "Name", type: "char", required: true }, { name: "sequence", label: "Sequence", type: "int" }, { name: "fold", label: "Folded in Kanban", type: "bool" }], cols: [{ key: "name", label: "Name" }, { key: "code", label: "Code" }, { key: "sequence", label: "Seq", type: "num" }] },
  { key: "terms", title: "Quotation Terms", model: "otm.terms.template", fields: [{ name: "name", label: "Name", type: "char", required: true }, { name: "is_default", label: "Default", type: "bool" }, { name: "body", label: "Terms (HTML)", type: "text", span: 2 }], cols: [{ key: "name", label: "Name" }, { key: "is_default", label: "Default", type: "bool" }] },
  { key: "product-categories", title: "Product Categories", model: "otm.product.category", fields: [{ name: "name", label: "Name", type: "char", required: true }], cols: [{ key: "name", label: "Name" }] },
  { key: "module-categories", title: "Project Module Categories", model: "otm.module.category", fields: [{ name: "name", label: "Name", type: "char", required: true }], cols: [{ key: "name", label: "Name" }] },
  { key: "expense-categories", title: "Expense Categories", model: "otm.expense.category", fields: [{ name: "name", label: "Name", type: "char", required: true }, { name: "active", label: "Active", type: "bool" }], cols: [{ key: "name", label: "Name" }, { key: "active", label: "Active", type: "bool" }] },
  { key: "departments", title: "Departments", model: "otm.department", fields: [{ name: "name", label: "Name", type: "char", required: true }], cols: [{ key: "name", label: "Name" }] },
  { key: "whatsapp", title: "WhatsApp Templates", model: "otm.whatsapp.template", fields: [{ name: "name", label: "Name", type: "char", required: true }, { name: "wa_template_name", label: "Approved Template Name (Meta)", type: "char", required: true }, { name: "language", label: "Language", type: "char" }, { name: "body_preview", label: "Fallback Message ({customer} {quotation} {amount})", type: "text", span: 2 }, { name: "active", label: "Active", type: "bool" }], cols: [{ key: "name", label: "Name" }, { key: "wa_template_name", label: "Meta Template" }, { key: "language", label: "Lang" }] },
];

export const SERVICE_TYPES: [string, string][] = [["vps", "VPS / Server"], ["domain", "Domain"], ["ssl", "SSL Certificate"], ["hosting", "Hosting"], ["email", "Email / Workspace"], ["api", "API / Subscription"], ["amc", "AMC / Support"], ["other", "Other"]];
export const SERVICE_CYCLES: [string, string][] = [["monthly", "Monthly"], ["quarterly", "Quarterly"], ["half_yearly", "Half-yearly"], ["yearly", "Yearly"], ["two_yearly", "Every 2 years"], ["none", "One-time / manual"]];
export const serviceFields: FieldDef[] = [
  { name: "name", label: "Service Name (e.g. Production VPS)", type: "char", required: true },
  { name: "project_id", label: "Project", type: "m2o", relation: "otm.project", required: true },
  { name: "service_type", label: "Type", type: "select", options: SERVICE_TYPES, required: true },
  { name: "provider", label: "Provider / Vendor", type: "char" },
  { name: "start_date", label: "Start Date", type: "date" },
  { name: "expiry_date", label: "Expiry Date", type: "date", required: true },
  { name: "renewal_cycle", label: "Renewal Cycle", type: "select", options: SERVICE_CYCLES, required: true },
  { name: "renewal_amount", label: "Renewal Amount", type: "float" },
  { name: "notify_days", label: "Notify before (days)", type: "int" },
  { name: "closed", label: "Closed / not renewing", type: "bool" },
  { name: "configuration", label: "Configuration / Plan (IP, specs, region, login URL - NO passwords)", type: "text", span: 2 },
];
