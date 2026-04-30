
export type OperatingHour = {
  day: number;    // 0 = Sunday, 1 = Monday, ..., 6 = Saturday
  open: string;   // "08:00" (24h format)
  close: string;  // "17:30" (24h format)
};

export interface CompanyApprover {
  uid: string;
  name: string;
  email: string;
}

export type Company = {
  id: string;
  name: string;
  accessCode?: string;
  mealPrice?: number;
  dailyTarget?: number;
  targetDays?: number[];        // day-of-week indices when dailyTarget applies (0=Sun … 6=Sat). Default [1,2,3,4] = Mon–Thu.
  billingNote?: string;
  // Purchase order approval assignments (per-company, allows same user across companies)
  approvers?: {
    coo?: CompanyApprover[];
    finanzas?: CompanyApprover[];
    ceo?: CompanyApprover[];
    accionista?: CompanyApprover[];
  };
  // Predictive restocking
  stockLookbackDays?: number;   // default 30 — how many days of movements to analyse
  restockLeadDays?: number;     // default 7  — pre-fill PO for anything running out within N days
  // AI planning
  targetFoodCostPct?: number;        // default 35 — food cost % ceiling for AI menu suggestion
  estimatedFoodCostPerMeal?: number; // MXN per meal — fallback when purchase orders aren't used
  // Billing
  billingEmail?: string;        // invoice recipient email
  billingStatus?: Record<string, 'pendiente' | 'enviado' | 'pagado'>; // key = 'yyyy-MM'
  requiresEmployeeSelection?: boolean;  // true = Televisa mode
  allowedCustomerDomains?: string[];
  paymentMethods?: ('nomina' | 'efectivo' | 'tarjeta' | 'transferencia')[];
  takeAwayEnabled?: boolean;
  orderPortalEnabled?: boolean;
  operatingHours?: OperatingHour[];
  estimatedPrepTime?: string;
  termsUrl?: string;
  privacyUrl?: string;
  heroImageUrl?: string;   // URL to hero/banner photo for the order portal (1280×480px recommended)
  portalDisplayName?: string;
  address?: string;
  orderPortalFlags?: {
    closedGateEnabled?: boolean;     // default true — block order submit when restaurant is closed
    portalDisabledScreen?: boolean;  // default true — render disabled screen when orderPortalEnabled === false
  };
  // CRM reverse-link: set when the company was created from a closed_won prospect
  prospectId?: string;
};

export interface RfidDevice {
  id?: string;
  name: string;                    // e.g., "IDEMIA Comedor Principal"
  ipAddress: string;               // public IP or hostname, e.g., "203.0.113.10"
  port?: number;                   // device HTTP port (default 80)
  type: 'idemia-morphoaccess';     // extensible for future device types
  companyId: string;
  active: boolean;
  lastSeen?: string;               // ISO timestamp of last successful poll
  username?: string;               // device admin username
  password?: string;               // device admin password (encrypted in production)
  pollIntervalMs?: number;         // polling interval (default 2000)
}

/** A single RFID tap event written by the Cloud Run poller */
export interface RfidTap {
  id?: string;
  deviceId: string;
  companyId: string;
  cardNumber: string;              // card UID from the IDEMIA reader
  timestamp: string;               // ISO-8601 when the tap occurred on the device
  processedAt?: string;            // ISO-8601 when the app processed this tap
  status: 'pending' | 'registered' | 'already-eaten' | 'unknown-card';
  employeeId?: string;             // matched employee ID (if found)
  employeeName?: string;           // matched employee name (for display)
  consumptionId?: string;          // created consumption ID (if registered)
}

export interface Employee {
  id?: string;
  employeeNumber: string;
  name: string;
  companyId: string;
  position?: string;           // job title e.g. "Cocinero", "Cajero"
  department?: string;
  email?: string;
  active: boolean;
  salaryPerQuincena?: number;  // fixed bi-weekly salary MXN
  paymentAmount?: number;      // kept for backwards compat
  voided?: boolean;
  startDate?: string;          // yyyy-MM-dd — set on creation
  endDate?: string;            // yyyy-MM-dd — set on deactivation
  cardNumber?: string;         // RFID card UID (e.g., MIFARE DESFire)
}

export interface OrderItem {
  itemId: string;
  name: string;
  price: number;
  quantity: number;
}

export interface Consumption {
  id?: string;
  employeeId: string;
  employeeNumber: string;
  name: string;
  companyId: string;
  timestamp: string; // ISO-8601
  voided: boolean;
  items?: OrderItem[];
  totalAmount?: number;
  status?: 'pending' | 'completed';
  orderNumber?: number;
  paymentMethod?: 'cash' | 'card' | 'transfer' | 'nomina' | 'efectivo' | 'tarjeta' | 'transferencia';
  customerNote?: string;
  completedAt?: string; // ISO-8601 — set when kitchen marks the order complete
  orderType?: 'eat_in' | 'take_away';
  scheduledFor?: string;
  selectedModifiers?: Record<string, string[]>;
  specialInstructions?: Record<string, string>;
  source?: 'pos' | 'portal';
  customerEmail?: string;
  completedItems?: Record<string, boolean>; // key: "itemId_index" → true when item is prepared
}

export interface UserProfile {
    uid: string;
    name: string;
    email: string;
    role: 'admin' | 'operations' | 'user' | 'customer' | 'coo' | 'finanzas' | 'ceo' | 'accionista';
    approvalRole?: 'coo' | 'finanzas' | 'ceo' | 'accionista';
    companyId?: string;
    photoURL?: string;
    phone?: string;
}

export interface AppConfiguration {
    id?: string;
    allowedDomains: string[];
}

export interface MenuItem {
    id: string;
    sku?: string;
    name: string;
    price: number;
    category: string;
    companyId: string;
    description?: string;
    imageUrl?: string;
    modifiers?: MenuItemModifier[];
    modifierGroupMeta?: Record<string, ModifierGroupMeta>; // keyed by group name
    available?: boolean;
}

export interface MenuItemModifier {
  id: string;
  name: string;
  group: string;
  priceAdjustment: number;
}

export interface ModifierGroupMeta {
  maxSelections?: number; // max items selectable in this group; undefined = no limit
}

export interface MenuSchedule {
  id?: string;
  companyId: string;
  menuItemIds: string[];
  name: string;
  active: boolean;
  timeRestriction?: {
    startTime: string; // "HH:mm"
    endTime: string;   // "HH:mm"
  };
  daysOfWeek?: number[]; // 0-6 (Sun-Sat), undefined = every day
}

// ─── Inventory ────────────────────────────────────────────────────────────────

export type StockUnit = 'kg' | 'L' | 'pz' | 'g' | 'ml';
export type MovementType = 'entrada' | 'salida' | 'ajuste' | 'merma';
export type PurchaseOrderStatus =
  | 'borrador'    // legacy Spanish values (kept for backward-compat)
  | 'enviado'
  | 'recibido'
  | 'draft'       // new English lifecycle values
  | 'sent'
  | 'confirmed'
  | 'received'
  | 'paid'        // payment confirmed — final state
  | 'cancelled';

export interface Ingredient {
  id?: string;
  name: string;
  unit: StockUnit;
  currentStock: number;
  minStock: number;
  category: string;
  costPerUnit: number; // MXN per unit
  supplierId?: string;
  catalogItemId?: string; // links to top-level catalogItems for price comparison
  active: boolean;
}

export interface StockMovement {
  id?: string;
  ingredientId: string;
  ingredientName: string; // denormalized for display
  type: MovementType;
  quantity: number; // always positive
  reason?: string;
  purchaseOrderId?: string;
  createdBy: string; // user uid
  timestamp: string; // ISO-8601
  unitCost: number; // cost at time of movement
  companyId?: string; // denormalized for collectionGroup queries
}

// ─── Suppliers (GLOBAL, top-level collection) ───────────────────────────────

export interface Supplier {
  id?: string;
  name: string;
  contactName?: string;
  phone?: string;
  email?: string;
  whatsapp?: string;
  paymentTerms?: string; // e.g. "15 días neto" — prints on PO PDF
  notes?: string;
  active: boolean;
  createdAt: string;     // ISO
  createdBy: string;     // uid
}

// ─── Catalog (GLOBAL, canonical product list) ───────────────────────────────

export interface CatalogItem {
  id?: string;
  name: string;
  category: string;
  canonicalUnit: StockUnit;
  description?: string;
  active: boolean;
  createdAt: string;
}

// ─── Supplier Prices (GLOBAL, append-only history log) ──────────────────────

export interface SupplierPrice {
  id?: string;
  supplierId: string;
  supplierName: string;    // denormalized
  catalogItemId: string;
  catalogItemName: string; // denormalized
  pricePerUnit: number;    // MXN, in canonicalUnit
  unit: StockUnit;         // must equal catalogItem.canonicalUnit
  validUntil?: string;     // ISO
  quoteId: string;         // groups rows entered in the same batch
  notes?: string;
  enteredAt: string;       // ISO
  enteredBy: string;       // uid
}

export interface PurchaseOrderItem {
  ingredientId: string;
  ingredientName: string;
  quantity: number;
  unitCost: number;
  received: boolean;
  catalogItemId?: string;    // if line came from catalog
  supplierPriceId?: string;  // snapshot of the price doc used
}

export interface PurchaseOrder {
  id?: string;
  supplierId: string;
  supplierName: string; // denormalized
  items: PurchaseOrderItem[];
  status: PurchaseOrderStatus;
  totalCost: number;
  createdAt: string; // ISO-8601
  receivedAt?: string; // ISO-8601
  createdBy: string;
  companyId: string; // denormalized — required for collectionGroup queries in costos
  sentAt?: string;           // ISO — when PO was sent to supplier
  sentTo?: string;           // supplier email at send time
  confirmedAt?: string;      // ISO — when supplier confirmed
  paidAt?: string;           // ISO-8601 — set when status transitions to 'paid'
}

// ─── Procurement (Compras) ────────────────────────────────────────────────────

export type PurchaseRequestStatus =
  | 'borrador'
  | 'pendiente_coo'
  | 'pendiente_finanzas'
  | 'pendiente_ceo'
  | 'pendiente_accionistas'
  | 'aprobado'
  | 'rechazado'
  | 'cancelado'
  | 'pagado';

export type PurchaseRequestCategory =
  | 'insumos'
  | 'equipo'
  | 'servicios'
  | 'mantenimiento'
  | 'otro';

export interface PurchaseRequestItem {
  description: string;
  quantity: number;
  unitCost: number;   // MXN
  totalCost: number;  // quantity * unitCost
}

export interface PurchaseRequestComment {
  uid: string;
  name: string;
  role: string;
  text: string;
  createdAt: string;  // ISO-8601
}

export interface ShareholderVote {
  name: string;
  approved: boolean;
  approvedAt: string | null;  // ISO-8601 or null if pending
}

export interface PurchaseRequestAssignee {
  uid: string;
  name: string;
}

export interface PurchaseRequest {
  id?: string;
  // Content
  title: string;
  description: string;
  category: PurchaseRequestCategory;
  items: PurchaseRequestItem[];
  totalAmount: number;         // MXN — sum of all item totalCost values
  supplierId?: string;
  supplierName?: string;       // denormalized
  // Step assignees — who is responsible for each approval step
  assignees?: {
    coo?: PurchaseRequestAssignee;
    finanzas?: PurchaseRequestAssignee;
    ceo?: PurchaseRequestAssignee;
    accionistas?: PurchaseRequestAssignee[];
  };
  // Workflow
  status: PurchaseRequestStatus;
  rejectedBy?: string;         // uid
  rejectedByName?: string;
  rejectedAt?: string;         // ISO-8601
  rejectedStep?: PurchaseRequestStatus;
  rejectionReason?: string;
  // Shareholder unanimous tracking (key = shareholder uid)
  shareholderApprovals: Record<string, ShareholderVote>;
  // Comments
  comments: PurchaseRequestComment[];
  // Meta
  createdBy: string;           // uid
  createdByName: string;       // denormalized
  companyId: string;           // denormalized for collectionGroup queries
  cafeteriaId?: string;
  // Timestamps
  createdAt: string;           // ISO-8601
  updatedAt: string;           // ISO-8601
  approvedAt?: string;         // ISO-8601 — set when status → aprobado
  paidAt?: string;             // ISO-8601 — set when status → pagado
  // Reminder tracking
  lastStatusChangedAt: string; // ISO-8601 — reset on every status change
  remindersSent: {
    day1: boolean;
    day2: boolean;
    day5: boolean;
  };
}

// ─── Recipes ──────────────────────────────────────────────────────────────────

export interface RecipeIngredient {
  ingredientId: string;
  ingredientName: string; // denormalized
  quantity: number;
  unit: StockUnit;
}

export interface Recipe {
  id?: string;
  menuItemId: string;
  menuItemName: string; // denormalized
  servings: number;
  ingredients: RecipeIngredient[];
  costPerPortion: number; // auto-calculated
  updatedAt: string; // ISO-8601
}

export type DayOfWeek = 'lunes' | 'martes' | 'miercoles' | 'jueves' | 'viernes';

export interface WeeklyMenu {
  id?: string;
  weekStartDate: string; // 'yyyy-MM-dd' — Monday
  companyId: string;
  days: Record<DayOfWeek, string[]>; // menuItemId[]
}

// ─── Invites ──────────────────────────────────────────────────────────────────

export interface UserInvite {
  id?: string;
  companyId: string;
  role: 'admin' | 'operations' | 'user' | 'customer';
  createdBy: string;       // admin uid
  createdAt: string;       // ISO-8601
  expiresAt: string;       // ISO-8601 (+7 days from createdAt)
  email?: string;          // optional — pre-fill hint only
  used: boolean;
}

// ─── Costs ────────────────────────────────────────────────────────────────────

export interface LaborCost {
  id?: string;
  companyId: string;
  weekStartDate: string; // 'yyyy-MM-dd' — Monday
  amount: number; // MXN
  notes?: string;
  createdBy: string;
}

// ─── Payroll ─────────────────────────────────────────────────────────────────

export interface Bonus {
  id?: string;
  employeeId: string;
  companyId: string;
  description: string;        // e.g. "Bono puntualidad"
  amount: number;             // MXN
  isRecurring: boolean;       // true = every quincena
  appliesTo?: string;         // 'yyyy-MM-dd' — only for one-time bonuses
  active: boolean;
  createdBy: string;
}

// ─── Operational Costs ──────────────────────────────────────────────────────

export type OperationalCostCategory =
  | 'renta'
  | 'mantenimiento'
  | 'desechables'
  | 'capacitacion'
  | 'seguros'
  | 'servicios'
  | 'otro'
  | 'reembolso';

export interface OperationalCost {
  id?: string;
  category: OperationalCostCategory;
  description: string;        // custom note
  amount: number;             // MXN
  month: string;              // 'yyyy-MM' format
  companyId: string;          // denormalized for collectionGroup
  createdAt: string;          // ISO-8601
  createdBy: string;          // uid
}

// ─── Surveys ─────────────────────────────────────────────────────────────────

export type SurveyQuestionType = 'star' | 'emoji' | 'text' | 'multiple_choice' | 'multi_select' | 'nps';

export interface SurveyQuestion {
  id: string;       // stable slug — used as key in answers Record (e.g. 'food_quality')
  text: string;     // question label shown to respondent
  type: SurveyQuestionType;
  required: boolean;
  options?: string[];    // choices for multiple_choice and multi_select
  maxSelections?: number; // for multi_select — max items user can pick
}

export interface Survey {
  id?: string;
  name: string;           // "Satisfacción Enero 2026"
  companyId: string;      // ties to existing Company doc
  status: 'active' | 'closed';
  questions: SurveyQuestion[];  // ordered, no limit
  createdAt: string;      // ISO-8601
  createdBy: string;      // admin uid
}

export interface SurveyResponse {
  id?: string;
  surveyId: string;
  companyId: string;                        // denormalized
  submittedAt: string;                      // ISO-8601
  answers: Record<string, number | string | string[]>; // questionId → 1–5 for ratings, string for text/mc, string[] for multi_select, number 0–10 for nps
  deviceFingerprint?: string;               // SHA-256 hash for duplicate prevention
}

// ─── CRM Prospect Pipeline ───────────────────────────────────────────────
// Internal sales pipeline. Top-level prospects/ collection, separate from
// multi-tenant client data. See docs/features/crm-pipeline-plan.md.

export type ProspectStage =
  | 'cold'
  | 'contacted'
  | 'discovery'
  | 'proposal'
  | 'negotiation'
  | 'closed_won'
  | 'closed_lost';

/** Active stages shown in the Pipeline kanban (not closed) */
export const ACTIVE_PROSPECT_STAGES: readonly ProspectStage[] = [
  'cold',
  'contacted',
  'discovery',
  'proposal',
  'negotiation',
] as const;

export const CLOSED_PROSPECT_STAGES: readonly ProspectStage[] = [
  'closed_won',
  'closed_lost',
] as const;

export type ProspectLostReason =
  | 'price'
  | 'fit'
  | 'budget'
  | 'no_response'
  | 'competitor'
  | 'timing'
  | 'other';

export type ProspectSizeBucket = '<50' | '50-200' | '200-1000' | '1000+';

export type ProspectPriority = 'alta' | 'media' | 'baja';
export type ProspectCanteen = 'yes' | 'no' | 'unknown';

export interface ProspectContact {
  name: string;
  role?: string;
  email?: string;
  phone?: string;
}

export interface ProspectLocation {
  city: string;            // required
  state?: string;
  country?: string;        // defaults to "MX" on create
}

export interface ProspectResearch {
  summary: string;         // markdown
  sources: string[];       // URLs
  generatedAt: string;     // ISO
  generatedBy: string;     // 'service_account' | uid
}

/** Discriminated union — adding a new type should fail every consumer's switch */
export type ProspectActivityType =
  | 'created'
  | 'stage_change'
  | 'note'
  | 'email_drafted'
  | 'email_sent'
  | 'call'
  | 'meeting'
  | 'follow_up'
  | 'snoozed';

export type ProspectActivity =
  | { id?: string; type: 'created';        payload: Record<string, never>;                                                          at: string; by: string }
  | { id?: string; type: 'stage_change';   payload: { from: ProspectStage; to: ProspectStage };                                     at: string; by: string }
  | { id?: string; type: 'note';           payload: { text: string };                                                               at: string; by: string }
  | { id?: string; type: 'email_drafted';  payload: { subject: string; snippet: string; templateId?: string };                      at: string; by: string }
  | { id?: string; type: 'email_sent';     payload: { subject: string; snippet: string; templateId?: string };                      at: string; by: string }
  | { id?: string; type: 'call';           payload: { summary: string; durationMin?: number };                                      at: string; by: string }
  | { id?: string; type: 'meeting';        payload: { summary: string; durationMin?: number };                                      at: string; by: string }
  | { id?: string; type: 'follow_up';      payload: { dueAt: string; note?: string };                                               at: string; by: string }
  | { id?: string; type: 'snoozed';        payload: { until: string; note?: string | null };                                         at: string; by: string };

export interface Prospect {
  id?: string;
  companyName: string;                          // required
  companyNameNormalized: string;                // required — lowercase NFD-stripped, used for dedup
  location: ProspectLocation;                   // city required
  industry?: string;
  website?: string;
  websiteNormalized?: string;                   // for dedup (lowercase, www. stripped, trailing / stripped)
  size?: ProspectSizeBucket;
  // Sales-strategy hints (V2 schema add — backfill imports them from notes
  // text where present; new entries set them via the modal).
  priority?: ProspectPriority;          // operator-assigned priority (alta/media/baja)
  hasCanteen?: ProspectCanteen;         // does the prospect already have an in-house canteen?
  competitor?: string;                  // free text — known incumbent (Sodexo, Eurest, Aramark, ISS, etc.)
  linkedinUrl?: string;                 // optional — surfaced as button in detail sheet
  assignedTo?: string;                  // uid of owner (Santiago vs Andrés); used by "Mis prospectos" filter
  stage: ProspectStage;
  stageEnteredAt?: string;              // ISO — used by "time in stage" sort + stale ring; set on stage_change
  contacts?: ProspectContact[];
  notes?: string;                               // operator-curated markdown
  research?: ProspectResearch;                  // set by AI script only
  last_activity_at: string;                     // ISO — denormalized for kanban + widget queries
  last_activity_type?: ProspectActivityType;    // denormalized
  nextActionAt?: string;                        // ISO — for follow-up surfacing
  lostReason?: ProspectLostReason;              // required if stage === 'closed_lost'
  lostNotes?: string;                           // optional free-text detail when closed_lost
  linkedCompanyId?: string;                     // one-way pointer set on closed_won
  source: 'manual' | 'ai_research';
  addedVia: 'web' | 'claude_code';
  archived: boolean;                            // soft-delete flag (default false)
  createdAt: string;
  updatedAt: string;
  createdBy: string;                            // uid | 'service_account'
}

export interface EmailTemplate {
  id?: string;
  name: string;
  subject: string;                              // supports {{placeholder}}
  body: string;                                 // supports {{placeholder}}, plain text or markdown
  placeholders?: string[];                      // e.g. ['companyName','firstName']
  stage?: ProspectStage;                        // optional binding
  createdAt: string;
  updatedAt: string;
  createdBy: string;
}
