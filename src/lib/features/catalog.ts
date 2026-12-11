/**
 * The single registry of all gateable features.
 * Plans (Starter / Pro / Enterprise) map to subsets of these
 * — never `if (package === 3)`. See docs §3.
 */
export const FEATURES = {
  // Package 1 — Site
  SITE_HOMEPAGE: "site.homepage",
  SITE_PRODUCTS: "site.products",
  SITE_CONTACT_FORM: "site.contact_form",
  SITE_BLOG: "site.blog",
  // Package 2 — Ecommerce
  ECOM_CART: "ecommerce.cart",
  ECOM_CHECKOUT: "ecommerce.checkout",
  ECOM_BUNDLES: "ecommerce.bundles",
  ECOM_DISCOUNTS: "ecommerce.discounts",
  ECOM_ACCOUNTS: "ecommerce.accounts",
  ECOM_UPSELLS: "ecommerce.upsells",
  // Package 3 — Automated Growth
  ANALYTICS_POSTHOG: "analytics.posthog",
  ANALYTICS_DASHBOARD: "analytics.dashboard",
  BEHAVIOR_TRACKING: "analytics.behavior_tracking",
  EVENT_TRACKING: "analytics.event_tracking",
  AUTOMATION_WORKFLOWS: "automation.workflows",
  AUTOMATION_ABANDONED_CART: "automation.abandoned_cart",
  AUTOMATION_JOURNEYS: "automation.journeys",
  EMAIL_AUTOMATION: "automation.email",
  MARKETING_AUTOMATION: "automation.marketing",
  INTEGRATIONS: "integrations.enabled",
  // Granular storefront/catalog toggles (the SlimDose list — see docs §6)
  STORE_CALCULATOR: "storefront.calculator",
  STORE_REVIEWS: "storefront.reviews",
  STORE_PRODUCT_SPECS: "storefront.product_specs",
  // Lab Reports (COA) and Protocols: the storefront pages AND their store-admin
  // managers. Distinct from STORE_PRODUCT_SPECS, which only gates the purity/COA
  // block on the product detail page. Operator-grantable, default OFF.
  STORE_COA: "storefront.coa",
  STORE_PROTOCOLS: "storefront.protocols",
  // Customer Assessment quiz (#assessment) and its store-admin Assessments
  // manager. Operator-grantable, default OFF — submissions hold health data.
  STORE_ASSESSMENT: "storefront.assessment",
  STORE_SEARCH: "storefront.search",
  STORE_CATEGORIES: "storefront.categories",
  STORE_COMMUNITY_LINK: "storefront.community_link",
  STORE_FLOATING_CART: "storefront.floating_cart",
  STORE_ORDER_TRACKING: "storefront.order_tracking",
  STORE_MULTI_CURRENCY: "storefront.multi_currency",
  STORE_RESELLER_PORTAL: "storefront.reseller",
  STORE_WHOLESALE_PRICING: "storefront.reseller.wholesale",
  STORE_RESELLER_PAGE: "storefront.reseller.page",
  STORE_CARD_STUDIO: "storefront.card_studio",
  STORE_SALES_ANALYTICS: "storefront.sales_analytics",
  STORE_SMART_CHECKOUT: "storefront.smart_checkout",
  STORE_ACCESS_CODE: "storefront.access_code",
  STORE_ADMIN_FEE: "storefront.admin_fee",
  // Checkout extras. Both operator-grantable, default OFF (outside every plan
  // ceiling), so no existing tenant changes behavior on deploy.
  STORE_QRPH_FEE: "storefront.qrph_fee",
  STORE_COURIER_BOOKING: "storefront.courier_booking_link",
  // Reconstitution Videos page (#videos, /videos/<key> share links): the owner
  // pastes tutorial LINKS (YouTube etc.), so nothing is hosted. Operator-grantable,
  // default OFF; once on, the owner still shows/hides the page.
  STORE_RECON_VIDEOS: "storefront.recon_videos",
  // Needle size choice at checkout (to-scale comparison, stamped server-side on
  // the order). Operator-grantable, default OFF; inert until the owner enables it.
  STORE_NEEDLE_CHOICE: "storefront.needle_choice",
  // Per-product protocol details: extra structured fields on each protocol
  // (short description, general info, how-to-use steps, precautions, storage
  // after reconstitution, product photo). Operator-grantable, default OFF and
  // outside every plan ceiling; only meaningful with STORE_PROTOCOLS. Not
  // granted → the fields are stripped server-side and hidden in the editor.
  STORE_PROTOCOL_DETAILS: "storefront.protocol_details",
  // Promo engine (the 11.11 toolkit). All operator-grantable, default OFF and
  // outside every plan ceiling — each changes what customers PAY, so no tenant
  // gets one by upgrading. Every grant is inert until the owner sets it up.
  //   • Voucher ladder: promo codes shown in the cart as spend targets
  //     ("Spend ₱1,200 more for ₱300 off") and auto-applied once reached.
  //   • Free-shipping threshold: store-wide free shipping over a minimum spend,
  //     with the "Add ₱X more" bar in the cart.
  //   • Sale Campaign: one start/end window (teaser + live countdown bar) that
  //     switches campaign-only sale prices, codes and free shipping on together.
  STORE_VOUCHER_LADDER: "storefront.voucher_ladder",
  STORE_FREE_SHIPPING_THRESHOLD: "storefront.free_shipping_threshold",
  STORE_SALE_CAMPAIGN: "storefront.sale_campaign",
  // Made-to-order catalog: products manufactured per order sell without an
  // inventory. Operator-grantable, default OFF (outside every plan ceiling) —
  // granting it removes a real safety gate, so no tenant gets it by upgrading.
  STORE_MADE_TO_ORDER: "storefront.made_to_order",
  // Shopper accounts: sign up / sign in on the storefront, "My Account" with
  // the customer's own order history, and the owner's Customers list.
  // Operator-grantable, default OFF (outside every plan ceiling) so no live
  // storefront grows an Account link on deploy.
  STORE_CUSTOMER_ACCOUNTS: "storefront.customer_accounts",
  // "My Group Buy Order": a buyer types the email AND phone they checked out
  // with and sees every order they placed in each group-buy round, merged, with
  // what is paid and what is still owed (no account needed). Operator-grantable,
  // default OFF (outside every plan ceiling) so no live storefront grows the
  // page or its links on deploy.
  STORE_MY_GROUPBUY_ORDER: "storefront.my_groupbuy_order",
  // Buyer contact & updates: on each order the admin records where the buyer
  // reached them (WhatsApp number / Telegram @username or number) and gets a
  // ready-to-send message per status (tracking number once shipped). Website +
  // app order screens. Operator-grantable, default OFF.
  STORE_BUYER_CONTACT: "storefront.buyer_contact",
  // Customer referrals: every shopper with an account gets a personal code and
  // share link. A new customer who uses it gets the owner's friend discount, and
  // once their order is confirmed the referrer earns a voucher or store credit
  // (the owner picks). Operator-grantable, default OFF.
  STORE_REFERRALS: "storefront.referrals",
  // Prize raffle promo: spend-earned tickets (1 per every ₱X), buyable raffle
  // slots, a checkout nudge and a round prize bubble. Tickets count once the
  // order is confirmed; the owner draws winners in the store admin.
  // Operator-grantable, default OFF.
  STORE_RAFFLE: "storefront.raffle",
  // Track-page delivery note (region → estimate card). Business/Automated
  // exclusive per the trial system; operator-grantable for legacy Starter stores.
  STORE_TRACK_NOTE: "storefront.track_note",
  // Owner-written Timeline (steps + current step) on the Track page and/or the
  // hero. Operator-grantable, default OFF (outside every plan ceiling).
  STORE_TIMELINE: "storefront.timeline",
  // Category sections: the catalog lists every category as its own section
  // under a sticky, scroll-following tab bar, and the owner arranges products
  // inside each category. Operator-grantable, default OFF (outside every plan
  // ceiling) so no live storefront changes layout on deploy.
  STORE_CATEGORY_SECTIONS: "storefront.category_sections",
  STORE_STAFF_ACCOUNTS: "storefront.staff_accounts",
  // Pepweb app community: customers sign in to the mobile app, and approved
  // members chat in channels / DMs with the store (docs/mobile-admin/COMMUNITY.md).
  // Operator-grantable, default OFF.
  MOBILE_COMMUNITY: "mobile.community",
  // Pepweb app shopping: customers sign in to the mobile app and browse, order
  // and track there (same checkout as the website). Operator-grantable,
  // default OFF. Chats stay behind MOBILE_COMMUNITY.
  MOBILE_SHOP: "mobile.shop",
  // Pepweb app Peptide Tracker (docs/mobile-admin/TRACKER.md): signed-in app
  // customers log doses, protocols, vials and check-ins, synced to their account.
  // Operator-grantable, default OFF; inert unless the customer app is open
  // (MOBILE_SHOP or MOBILE_COMMUNITY). Store owners never read tracker data.
  MOBILE_TRACKER: "mobile.tracker",
  // Child of MOBILE_TRACKER (masterSwitchFor): customers may copy one of the
  // store's Protocols into an editable tracker draft. Also needs STORE_PROTOCOLS.
  MOBILE_TRACKER_GUIDE_IMPORT: "mobile.tracker.guide_import",
  // Pepweb app promo & event notifications (lib/mobile/promo-push.ts): the store
  // team writes a promo or event and pushes it to app customers who OPTED IN.
  // Operator-grantable, default OFF; inert unless the customer app is open.
  MOBILE_PROMO_PUSH: "mobile.promo_push",
  // Pepweb app Live view (lib/presence): the store team sees who is on the
  // website / app right now, what they are looking at and who is at checkout.
  // APP EXCLUSIVE: there is no website admin screen for it. Sold on its own;
  // stores with Sales Analytics keep getting it too (liveViewEntitled).
  MOBILE_LIVE_VIEW: "mobile.live_view",
  // Sales Analytics internals. Each key toggles one slice of the store-admin
  // Sales Analytics view; all of them are inert while the module itself
  // (STORE_SALES_ANALYTICS) is off. They sit in every plan ceiling (default ON)
  // so granting the module lights up the full dashboard; the operator revokes
  // individual slices per tenant from admin → Features.
  SA_SECTION_REVENUE: "storefront.sales_analytics.revenue",
  SA_SECTION_PRODUCTS: "storefront.sales_analytics.products",
  SA_SECTION_GROUP_BUYS: "storefront.sales_analytics.group_buys",
  SA_SECTION_CUSTOMERS: "storefront.sales_analytics.customers",
  SA_REPORT_DAILY: "storefront.sales_analytics.report_daily",
  SA_REPORT_WEEKLY: "storefront.sales_analytics.report_weekly",
  SA_REPORT_MONTHLY: "storefront.sales_analytics.report_monthly",
  SA_EXPORT_EXCEL: "storefront.sales_analytics.export_excel",
  SA_EXPORT_PDF: "storefront.sales_analytics.export_pdf",
  // Transactional notifications
  NOTIFY_EMAIL: "notify.email",
  NOTIFY_TELEGRAM: "notify.telegram",
  // Merchant "you received an order" alert emailed to the store owner (the email
  // sibling of NOTIFY_TELEGRAM). Delivered via the tenant's PostHog Messaging —
  // Automated-package feature. See lib/analytics/admin-notify.ts.
  NOTIFY_ADMIN_ORDER: "notify.admin_order",
  // Group Buy Management Module
  GB_MODULE: "groupbuy.module",
  GB_CREATE: "groupbuy.create",
  GB_EDIT: "groupbuy.edit",
  GB_DUPLICATE: "groupbuy.duplicate",
  GB_ARCHIVE: "groupbuy.archive",
  GB_SCHEDULED: "groupbuy.scheduled",
  // NOTE: no GB_MULTIPLE_ACTIVE. Exactly one active round per tenant is an
  // invariant (rule #4) enforced by the DB partial unique index
  // group_buys_one_active_per_tenant — never an entitlement, because Postgres
  // cannot see a tenant's grants and the constraint must hold unconditionally.
  GB_PRODUCT_ASSIGNMENT: "groupbuy.product_assignment",
  GB_SUPPLIER_REPORTS: "groupbuy.supplier_reports",
  GB_RULES: "groupbuy.rules",
  // Storefront "two ways to order" home (on-hand list + live group-buy card;
  // design "K Glow Store.dc.html"). Operator-grantable per tenant, default OFF —
  // turns the storefront home into the two-ways layout (resolveHomeLayout).
  GB_TWO_WAYS_HOME: "groupbuy.two_ways_home",
  // Paid, admin-approved join (lib/storefront/gb-membership.ts). Operator-
  // grantable per tenant, default OFF; inert until the owner also turns on
  // "Require paid join" for a round. Revoking it reopens every paid round.
  GB_PAID_ACCESS: "groupbuy.paid_access",
  // Bunuan — the kit-fill phase after Open: only variations with an unfinished
  // kit stay buyable, capped at exactly the vials needed (src/modules/bunuan).
  // Ligwak — the leftover vials that don't make a kit are suggested, decided
  // and locked, which re-totals the orders (src/modules/ligwak). Both
  // operator-grantable, default OFF; with neither, a round's stage stays "open"
  // and nothing changes (docs/bunuan/README.md).
  GB_BUNUAN: "groupbuy.bunuan",
  GB_LIGWAK: "groupbuy.ligwak",
  // Excel & Supplier Reports — granular controls under "Supplier reports"
  GB_REPORT_EXCEL: "groupbuy.reports.excel",
  GB_REPORT_CSV: "groupbuy.reports.csv",
  GB_REPORT_PDF: "groupbuy.reports.pdf",
  GB_REPORT_AUTO_ON_CLOSE: "groupbuy.reports.auto_on_close",
  GB_REPORT_CUSTOMER_BREAKDOWN: "groupbuy.reports.customer_breakdown",
  GB_REPORT_PRODUCT_BREAKDOWN: "groupbuy.reports.product_breakdown",
  GB_REPORT_SUPPLIER_SUMMARY: "groupbuy.reports.supplier_summary",
} as const;

export type FeatureKey = (typeof FEATURES)[keyof typeof FEATURES];

// Inert ceiling scaffolding. Sales Analytics slices stay off until the operator
// grants STORE_SALES_ANALYTICS; Group Buy building blocks stay off until GB_MODULE
// is granted (resolveGroupBuyCaps ANDs each with GB_MODULE). They sit in EVERY plan
// ceiling so granting the master switch lights the module up — masterSwitchFor in
// plan-scope.ts keeps them out of the VISIBLE/active default set. The GB advanced
// extras (scheduling, parallel runs, auto-on-close) are operator add-ons
// (OPERATOR_GRANTABLE), outside every plan ceiling — not here.
const SALES_ANALYTICS_SCAFFOLDING: FeatureKey[] = [
  FEATURES.SA_SECTION_REVENUE,
  FEATURES.SA_SECTION_PRODUCTS,
  FEATURES.SA_SECTION_GROUP_BUYS,
  FEATURES.SA_SECTION_CUSTOMERS,
  FEATURES.SA_REPORT_DAILY,
  FEATURES.SA_REPORT_WEEKLY,
  FEATURES.SA_REPORT_MONTHLY,
  FEATURES.SA_EXPORT_EXCEL,
  FEATURES.SA_EXPORT_PDF,
];
// Reseller children. Like the Group Buy scaffolding, these sit in EVERY plan
// ceiling and are ANDed with the parent (storefront.reseller) by masterSwitchFor,
// so a plan that does not grant the parent exposes nothing. Keeping the Reseller
// PAGE here is what preserves the live #merchant portals: tenants that have the
// parent today keep the page with no migration and no operator action.
//
// Wholesale PRICING is deliberately NOT here — it is operator-grantable only
// (default OFF), because switching it on changes what customers are charged. No
// existing store's prices move until an operator grants it per tenant.
const RESELLER_SCAFFOLDING: FeatureKey[] = [FEATURES.STORE_RESELLER_PAGE];

const GROUP_BUY_SCAFFOLDING: FeatureKey[] = [
  FEATURES.GB_CREATE,
  FEATURES.GB_EDIT,
  FEATURES.GB_DUPLICATE,
  FEATURES.GB_ARCHIVE,
  FEATURES.GB_PRODUCT_ASSIGNMENT,
  FEATURES.GB_SUPPLIER_REPORTS,
  FEATURES.GB_REPORT_CSV,
  FEATURES.GB_REPORT_EXCEL,
  FEATURES.GB_REPORT_PDF,
  FEATURES.GB_REPORT_CUSTOMER_BREAKDOWN,
  FEATURES.GB_REPORT_PRODUCT_BREAKDOWN,
  FEATURES.GB_REPORT_SUPPLIER_SUMMARY,
];

// Plan key → feature keys (the CEILING). Seeded into plans/plan_features and
// operator-editable without deploy via /admin/plans (plan_features_config).
const STARTER: FeatureKey[] = [
  FEATURES.SITE_HOMEPAGE,
  FEATURES.SITE_PRODUCTS,
  FEATURES.SITE_CONTACT_FORM,
  FEATURES.SITE_BLOG,
  FEATURES.STORE_PRODUCT_SPECS,
  FEATURES.STORE_SEARCH,
  FEATURES.STORE_CATEGORIES,
  FEATURES.STORE_COMMUNITY_LINK,
  FEATURES.STORE_CALCULATOR,
  // Default-on but only surfaces the gated #merchant page once the store owner
  // also sets a reseller access code — so being in the ceiling exposes nothing.
  FEATURES.STORE_RESELLER_PORTAL,
  // Checkout admin fee: default ON so a tenant that configured a fee keeps it;
  // the operator revokes it per tenant to drop the whole admin-fee section.
  FEATURES.STORE_ADMIN_FEE,
  ...SALES_ANALYTICS_SCAFFOLDING,
  ...GROUP_BUY_SCAFFOLDING,
  ...RESELLER_SCAFFOLDING,
];

// Business tier — the curated inclusion set (pepstack-davao reference): 15 VISIBLE
// functionalities (site + catalog + core storefront checkout + admin fee) plus the
// inert SA/GB scaffolding so those modules stay enable-able per tenant.
// Deliberately NOT `...STARTER`: Business drops the Reseller portal and does not
// default Customer accounts / Bundles / Upsells / Multi-currency / Email
// notifications / Staff Accounts. Those live in ENTERPRISE and remain
// operator-grantable per tenant (see OPERATOR_GRANTABLE).
const PRO: FeatureKey[] = [
  // Site
  FEATURES.SITE_HOMEPAGE,
  FEATURES.SITE_CONTACT_FORM,
  FEATURES.SITE_BLOG,
  FEATURES.STORE_COMMUNITY_LINK,
  // Catalog
  FEATURES.SITE_PRODUCTS,
  FEATURES.STORE_PRODUCT_SPECS,
  FEATURES.STORE_SEARCH,
  FEATURES.STORE_CATEGORIES,
  FEATURES.STORE_CALCULATOR,
  // Core storefront / checkout
  FEATURES.ECOM_CART,
  FEATURES.ECOM_CHECKOUT,
  FEATURES.ECOM_DISCOUNTS,
  FEATURES.STORE_FLOATING_CART,
  FEATURES.STORE_ORDER_TRACKING,
  FEATURES.STORE_ADMIN_FEE,
  // Business/Automated exclusive (trial system): the Track-page delivery note.
  // Deliberately NOT in STARTER — the trial's Starter downgrade keeps it locked.
  FEATURES.STORE_TRACK_NOTE,
  ...SALES_ANALYTICS_SCAFFOLDING,
  ...GROUP_BUY_SCAFFOLDING,
  ...RESELLER_SCAFFOLDING,
];

// Automated tier — the full platform. A superset of Business that RE-ADDS the
// ecommerce/notification/owner features Business no longer defaults (so the top
// tier is unchanged from before), then layers analytics + automation. The Group
// Buy advanced extras are NOT bundled — they are operator add-ons on every plan
// (OPERATOR_GRANTABLE), granted per tenant and never auto-on.
const ENTERPRISE: FeatureKey[] = [
  ...PRO,
  // Re-added so Automated keeps everything the old Business ceiling had.
  FEATURES.ECOM_BUNDLES,
  FEATURES.ECOM_ACCOUNTS,
  FEATURES.ECOM_UPSELLS,
  FEATURES.STORE_MULTI_CURRENCY,
  FEATURES.STORE_RESELLER_PORTAL,
  FEATURES.NOTIFY_EMAIL,
  FEATURES.STORE_STAFF_ACCOUNTS,
  // Growth & automation
  FEATURES.ANALYTICS_POSTHOG,
  FEATURES.ANALYTICS_DASHBOARD,
  FEATURES.BEHAVIOR_TRACKING,
  FEATURES.EVENT_TRACKING,
  FEATURES.AUTOMATION_WORKFLOWS,
  FEATURES.AUTOMATION_ABANDONED_CART,
  FEATURES.AUTOMATION_JOURNEYS,
  FEATURES.EMAIL_AUTOMATION,
  FEATURES.MARKETING_AUTOMATION,
  FEATURES.INTEGRATIONS,
  FEATURES.NOTIFY_TELEGRAM,
  // Admin order-alert email — Automated package, alongside the Telegram alert.
  FEATURES.NOTIFY_ADMIN_ORDER,
];

export const PLAN_FEATURES: Record<string, FeatureKey[]> = {
  starter: STARTER,
  pro: PRO,
  enterprise: ENTERPRISE,
};

export const ALL_FEATURES = Object.values(FEATURES);

/**
 * Features outside every plan's default set (so OFF for all tenants until the
 * platform operator grants them) that are still toggleable per tenant from
 * admin → Features on any plan — they never show "Locked · upgrade plan".
 * Grants persist as TenantFeatureOverride rows (DB) / features.json (demo).
 */
export const OPERATOR_GRANTABLE: ReadonlySet<FeatureKey> = new Set([
  // Telegram order alerts. It rides the Automated/Enterprise plan ceilings, but
  // a Starter or Business tenant who wants order pushes into a chat had no way to
  // be given them — the admin Features row rendered "Locked · upgrade plan" for a
  // feature that costs the platform nothing to grant. Same trap the Reseller
  // parent was in. Granting it is inert on its own: the store owner still has to
  // connect a bot and link a chat before a single message is sent.
  FEATURES.NOTIFY_TELEGRAM,
  FEATURES.STORE_CARD_STUDIO,
  // Reviews / testimonials page. Outside every plan ceiling (default OFF) so no
  // tenant surfaces the Reviews page or its store-admin manager until the
  // operator grants it per tenant. Once granted, the store owner still controls
  // the page via the "Reviews page" branding toggle (resolveShowReviews ANDs the
  // two). Revoking hides the storefront page/nav AND the store-admin manager.
  FEATURES.STORE_REVIEWS,
  // Lab Reports (COA) and Protocols. Same two-layer shape as Reviews: outside
  // every plan ceiling (default OFF) so no tenant surfaces either page or its
  // store-admin manager until the operator grants it per tenant. Historically
  // these had NO entitlement at all — the owner's branding toggle was the only
  // gate, so every plan got both managers. Existing tenants are backfilled a
  // grant (scripts/backfill-coa-protocols-grants.ts) so nothing disappears.
  FEATURES.STORE_COA,
  FEATURES.STORE_PROTOCOLS,
  // Assessment quiz: same shape — outside every plan ceiling, granted per tenant.
  FEATURES.STORE_ASSESSMENT,
  FEATURES.STORE_SALES_ANALYTICS,
  FEATURES.STORE_SMART_CHECKOUT,
  // The Reseller PARENT. It sits in the Starter and Automated ceilings but NOT
  // Business/Pro, and every child is ANDed with it (resellerCapsFrom) — so on a
  // Pro tenant the two children rendered as live toggles above a parent the
  // operator could not reach, and switching them on did nothing. Nova Lab shipped
  // in exactly that state. Grantable per tenant fixes it without moving any plan
  // ceiling: the parent still "exposes nothing" on its own (FEATURE_META), the
  // children keep their own gates, and no existing tenant's storefront changes.
  FEATURES.STORE_RESELLER_PORTAL,
  // Wholesale (MOQ) pricing — the Reseller feature's pricing child. Outside every
  // plan ceiling (default OFF) because granting it changes what customers pay:
  // products configured with an MOQ start charging the wholesale price once the
  // combined quantity is reached. Two gates stack, so a grant alone is inert —
  // the store owner must still enable wholesale on each product, and existing
  // products are never auto-enabled.
  FEATURES.STORE_WHOLESALE_PRICING,
  // Private-store access code gate. Same two-layer shape as Reviews: this
  // entitlement is ANDed with the owner's branding accessGate.enabled toggle and
  // a code actually being set (see the storefront layout). It was declared in the
  // catalog but sat in NO plan ceiling and NOT here — so the admin Features row
  // rendered "Locked · upgrade to <null>" and the gate could never be granted to
  // any tenant. Default OFF; granting it does not gate a store on its own.
  FEATURES.STORE_ACCESS_CODE,
  // Group Buy: both the management module (GB_MODULE) and the order-rules engine
  // (GB_RULES, gated independently of the module) are off for every tenant until
  // the operator grants them per tenant from admin → Features.
  FEATURES.GB_MODULE,
  FEATURES.GB_RULES,
  // The "two ways to order" storefront home — sold per tenant by the operator on
  // any plan, default OFF everywhere. Standalone (not ANDed with GB_MODULE): a
  // tenant can run the two-ways home for on-hand products even without the GB
  // manager, and the live group-buy card only appears when a round is actually live.
  FEATURES.GB_TWO_WAYS_HOME,
  // Staff Accounts is a Business/Automated plan feature (default ON there), but
  // also operator-grantable so a Starter tenant can be switched on individually
  // without upgrading. For Starter it stays OFF until the operator grants it.
  FEATURES.STORE_STAFF_ACCOUNTS,
  // Delivery Note became Business/Automated exclusive with the trial system.
  // Grantable so legacy Starter stores that relied on it can be re-enabled
  // per tenant without a plan upgrade.
  FEATURES.STORE_TRACK_NOTE,
  // Group Buy advanced extras (scheduled runs, parallel runs, auto-report on
  // close). Sold per tenant by the operator on ANY plan — never bundled into a
  // package ceiling, so they are default OFF everywhere and never plan-locked.
  // Like the GB scaffolding they stay inert until GB_MODULE is also granted
  // (resolveGroupBuyCaps ANDs every capability with the module switch).
  FEATURES.GB_SCHEDULED,
  FEATURES.GB_REPORT_AUTO_ON_CLOSE,
  // Paid group-buy join. Changes what customers PAY and who may see a round,
  // so — like Wholesale pricing — it lives outside every plan ceiling.
  FEATURES.GB_PAID_ACCESS,
  // Bunuan + Ligwak change what customers can buy and what they finally pay,
  // so — like Paid Access — they live outside every plan ceiling.
  FEATURES.GB_BUNUAN,
  FEATURES.GB_LIGWAK,
  // QR PH processing fee. Outside every plan ceiling (default OFF) for the same
  // reason as Wholesale pricing: granting it changes what customers PAY. A grant
  // alone is still inert — the store owner must also tag one of their payment
  // methods as QR PH, and no existing method is ever auto-tagged.
  FEATURES.STORE_QRPH_FEE,
  // Courier booking link. Default OFF and sold per tenant; a grant is inert
  // until the owner pastes a URL onto one of their couriers.
  FEATURES.STORE_COURIER_BOOKING,
  // Reconstitution Videos + checkout Needle Size. Default OFF, sold per tenant;
  // both are inert until the owner adds a video / switches the picker on.
  FEATURES.STORE_RECON_VIDEOS,
  FEATURES.STORE_NEEDLE_CHOICE,
  // Per-product protocol details. Default OFF, sold per tenant; saved details
  // are kept (never shown) while the grant is off.
  FEATURES.STORE_PROTOCOL_DETAILS,
  // The promo engine. Default OFF and sold per tenant — each changes what
  // customers pay; every grant is inert until the owner sets the piece up, and
  // placeStorefrontOrderAction re-checks each entitlement before applying it.
  FEATURES.STORE_VOUCHER_LADDER,
  FEATURES.STORE_FREE_SHIPPING_THRESHOLD,
  FEATURES.STORE_SALE_CAMPAIGN,
  // Customer accounts. Default OFF and granted per tenant — see the key above.
  FEATURES.STORE_CUSTOMER_ACCOUNTS,
  // My Group Buy Order. Default OFF and granted per tenant — it publishes a
  // lookup of a buyer's round orders, so the operator decides which stores
  // offer it. The lookup action re-checks this entitlement server-side.
  FEATURES.STORE_MY_GROUPBUY_ORDER,
  // Buyer contact & updates. Default OFF and granted per tenant; the save
  // action and the app endpoint re-check it server-side.
  FEATURES.STORE_BUYER_CONTACT,
  // Customer referrals. Default OFF and granted per tenant; every referral,
  // voucher and store-credit path re-checks it server-side.
  FEATURES.STORE_REFERRALS,
  // Raffle promo. Default OFF and granted per tenant; placement, the entries
  // list and the draw re-check it server-side.
  FEATURES.STORE_RAFFLE,
  // Timeline. Default OFF; a grant is inert until the owner writes steps and
  // switches it on in the store admin's Timeline editor.
  FEATURES.STORE_TIMELINE,
  // Category sections. Default OFF and granted per tenant; revoking it puts the
  // store back on the filter-chip catalog and keeps every saved arrangement.
  FEATURES.STORE_CATEGORY_SECTIONS,
  // Made-to-order catalog. Outside every plan ceiling (default OFF) because
  // granting it REMOVES a safety gate rather than adding a surface: a marked
  // product can be ordered in any quantity and never deducts stock. A grant is
  // still inert on its own — no existing product is ever auto-marked — and
  // revoking it puts every marked product straight back on the stock gate
  // (stripMadeToOrder, applied at render and again at placement).
  FEATURES.STORE_MADE_TO_ORDER,
  // Pepweb app community (customer app sign-in + chats). Default OFF; a grant
  // still needs the owner to approve each member before they see anything.
  FEATURES.MOBILE_COMMUNITY,
  // Pepweb app shopping (customer app sign-in + ordering, no chats). Default OFF.
  FEATURES.MOBILE_SHOP,
  // Pepweb app Peptide Tracker + its store-guide import. Default OFF; a grant
  // only shows the Tracker tab on a new app build for a store whose customer
  // app is open (trackerAccess in lib/mobile/tracker-access).
  FEATURES.MOBILE_TRACKER,
  FEATURES.MOBILE_TRACKER_GUIDE_IMPORT,
  // Pepweb app promo & event pushes. Default OFF; customers still have to opt in.
  FEATURES.MOBILE_PROMO_PUSH,
  // Live view (app exclusive). Default OFF; Sales Analytics stores have it anyway.
  FEATURES.MOBILE_LIVE_VIEW,
]);

/** Legacy plan keys → current tier keys (kept so older fixtures keep resolving). */
const PLAN_ALIASES: Record<string, string> = {
  basic: "starter",
  ecommerce: "pro",
  growth: "enterprise",
};

/** The feature set a plan permits — the ceiling. Toggles operate within it. */
export function planFeatureSet(planKey: string): Set<FeatureKey> {
  const key = PLAN_FEATURES[planKey] ? planKey : (PLAN_ALIASES[planKey] ?? planKey);
  return new Set(PLAN_FEATURES[key] ?? STARTER);
}

/**
 * Human-readable metadata for the admin Features panel.
 * `group` controls how toggles are clustered in the UI; ordering follows
 * FEATURE_GROUPS.
 */
export const FEATURE_GROUPS = [
  "Site",
  "Catalog",
  "Ecommerce",
  "Reseller",
  "Sales Analytics",
  "Group Buy",
  "Notifications",
  "Growth & Automation",
  "Integrations",
] as const;

export type FeatureGroup = (typeof FEATURE_GROUPS)[number];

export type FeatureMeta = { label: string; description: string; group: FeatureGroup };

export const FEATURE_META: Record<FeatureKey, FeatureMeta> = {
  [FEATURES.SITE_HOMEPAGE]: { label: "Homepage", description: "Public storefront landing page.", group: "Site" },
  [FEATURES.SITE_CONTACT_FORM]: { label: "Contact form", description: "Lets visitors send enquiries.", group: "Site" },
  [FEATURES.SITE_BLOG]: { label: "Research / blog", description: "Articles section and its nav link.", group: "Site" },
  [FEATURES.STORE_COMMUNITY_LINK]: { label: "Community link", description: "Link out to a Telegram/Discord community.", group: "Site" },

  [FEATURES.SITE_PRODUCTS]: { label: "Product catalog", description: "Product listing and detail pages.", group: "Catalog" },
  [FEATURES.STORE_PRODUCT_SPECS]: { label: "Product specs", description: "Purity, COA and spec details on product pages.", group: "Catalog" },
  [FEATURES.STORE_SEARCH]: { label: "Product search", description: "Catalog search box.", group: "Catalog" },
  [FEATURES.STORE_CATEGORIES]: { label: "Categories", description: "Browse products by category.", group: "Catalog" },
  [FEATURES.STORE_CALCULATOR]: { label: "Dosage calculator", description: "Reconstitution / dosage calculator tool.", group: "Catalog" },
  [FEATURES.STORE_CARD_STUDIO]: { label: "Card Studio", description: "Product card design studio in the store admin (presets, templates, per-card styling).", group: "Catalog" },
  [FEATURES.STORE_REVIEWS]: { label: "Product reviews", description: "Customer reviews / testimonials page on the storefront and its Reviews manager in the store admin. The owner uploads a photo, writes the description (with its own font / size / weight / colour) and connects each review to any number of products. A connected review also shows under that product's description. Operator-grantable, default OFF. Once on, the store owner still shows/hides the page from the branding editor.", group: "Catalog" },
  [FEATURES.STORE_COA]: { label: "Lab reports (COA)", description: "Certificate-of-analysis page on the storefront and its Lab Results manager in the store admin. Operator-grantable, default OFF. Once on, the store owner still shows/hides the page from the branding editor. Separate from “Product specs”, which only gates the COA block on product pages.", group: "Catalog" },
  [FEATURES.STORE_ASSESSMENT]: { label: "Assessment quiz", description: "Customer goals quiz on the storefront (#assessment) that recommends products from the store's own catalog, plus the Assessments manager in the store admin (submissions + goal→product keywords). Operator-grantable, default OFF. Submissions include self-reported medical history and are visible to the owner and permitted staff only.", group: "Catalog" },
  [FEATURES.STORE_PROTOCOLS]: { label: "Protocols", description: "Peptide protocol guides page on the storefront and its Protocols manager in the store admin. Operator-grantable, default OFF. Once on, the store owner still shows/hides the page from the branding editor.", group: "Catalog" },

  [FEATURES.ECOM_CART]: { label: "Shopping cart", description: "Add-to-cart and cart page.", group: "Ecommerce" },
  [FEATURES.ECOM_CHECKOUT]: { label: "Checkout", description: "Order placement and payment.", group: "Ecommerce" },
  [FEATURES.ECOM_BUNDLES]: { label: "Product bundles", description: "Sell grouped product bundles.", group: "Ecommerce" },
  [FEATURES.ECOM_DISCOUNTS]: { label: "Discount codes", description: "Coupon and promo codes at checkout.", group: "Ecommerce" },
  [FEATURES.ECOM_ACCOUNTS]: { label: "Customer accounts", description: "Customer login and order history.", group: "Ecommerce" },
  [FEATURES.ECOM_UPSELLS]: { label: "Upsells", description: "Cross-sell and upsell offers.", group: "Ecommerce" },
  [FEATURES.STORE_FLOATING_CART]: { label: "Floating cart", description: "Persistent floating cart widget.", group: "Ecommerce" },
  [FEATURES.STORE_ORDER_TRACKING]: { label: "Order tracking", description: "Public order-status / tracking lookup page.", group: "Ecommerce" },
  [FEATURES.STORE_MULTI_CURRENCY]: { label: "Multi-currency", description: "Display and charge in multiple currencies.", group: "Ecommerce" },
  [FEATURES.STORE_RESELLER_PORTAL]: { label: "Reseller", description: "Parent switch for everything wholesale. On its own it exposes nothing. It enables the two children below, and revoking it turns both off regardless of their own state.", group: "Reseller" },
  [FEATURES.STORE_WHOLESALE_PRICING]: { label: "Wholesale pricing", description: "Per-product wholesale pricing on the REGULAR storefront: product cards, product pages, cart and checkout. The store owner sets a minimum order quantity and a wholesale unit price on each product; once the customer's combined quantity for that product reaches the MOQ (all of a product's variations count toward the same number), the whole quantity is charged at the wholesale price. Needs no reseller page. Operator-grantable, default OFF. Granting it changes what customers pay. Existing products are never auto-enabled.", group: "Reseller" },
  [FEATURES.STORE_RESELLER_PAGE]: { label: "Wholesale reseller page", description: "The dedicated, access-code gated #merchant wholesale price list and its Reseller Portal manager in the store admin. Prices through the SAME per-product wholesale config as Wholesale pricing. It is a second surface, not a second pricing system, and it is not required for wholesale pricing to work.", group: "Reseller" },
  [FEATURES.STORE_SALES_ANALYTICS]: { label: "Sales Analytics", description: "Sales Analytics view in the store admin (revenue & insights).", group: "Ecommerce" },
  [FEATURES.STORE_SMART_CHECKOUT]: { label: "Smart Checkout", description: "Smart Cart & Checkout rules view in the store admin: cart restrictions, checkout validations and custom messages. Off hides the editor and stops saved rules from constraining the cart.", group: "Ecommerce" },
  [FEATURES.STORE_ACCESS_CODE]: { label: "Access code gate", description: "Private-store access code: visitors must enter a code to view the storefront. Off hides the Access Code manager in the store admin and stops the gate from being enforced. Operator-grantable, default OFF.", group: "Ecommerce" },
  [FEATURES.STORE_ADMIN_FEE]: { label: "Admin fee", description: "The flat checkout admin (service) fee, configured per tenant in platform settings → Admin fee. Off hides the section, drops the fee line at checkout and stops orders charging it; saved label/amount are kept for when it's switched back on.", group: "Ecommerce" },
  [FEATURES.STORE_QRPH_FEE]: { label: "QR PH processing fee", description: "Adds a configurable processing fee (default 2%) at checkout when the customer pays with QR PH, because QR PH charges the merchant a percentage, unlike GCash or a bank transfer. The store owner tags which of their payment methods is the QR PH one (Payment Methods \u2192 QR PH account); untagged methods are never charged. The fee is shown as its own line before the customer places the order and is re-derived server-side at placement. Operator-grantable, default OFF. Granting it changes what customers pay. A grant alone charges nothing until a method is tagged.", group: "Ecommerce" },
  [FEATURES.STORE_MADE_TO_ORDER]: { label: "Made-to-order products", description: "Lets the store owner mark a product \u201cMade to order\u201d: it is manufactured after the order is placed, so it sells with no inventory at all: never \u201cSold out\u201d, no cart cap, and confirming an order does not deduct stock. Set per product in the product editor and in Inventory, so a store can mix made-to-order items with stocked ones. Products the owner has not marked keep their normal stock gate. Operator-grantable, default OFF. Granting it removes an inventory safeguard; revoking it puts every marked product straight back on the stock gate.", group: "Catalog" },
  [FEATURES.STORE_CUSTOMER_ACCOUNTS]: { label: "Customer accounts", description: "Shoppers can create an account on the storefront (name, email, password), sign in, and open My Account to see their own order history, statuses and tracking. Orders placed while signed in are linked to the account; guest checkout keeps working. The store owner gets a Customers list in the store admin (with disable/enable). Operator-grantable, default OFF.", group: "Ecommerce" },
  [FEATURES.STORE_RAFFLE]: { label: "Raffle promo", description: "A prize raffle for a set time: one ticket for every ₱X a customer spends, optional raffle slots to buy (with an order or on their own), an \"add ₱X more for a chance to win\" nudge at checkout and a round prize bubble while browsing. Tickets count once the order is confirmed. The owner sees every entry, exports the list and draws winners in the store admin. Operator-grantable, default OFF.", group: "Ecommerce" },
  [FEATURES.STORE_REFERRALS]: { label: "Customer referrals", description: "Every shopper with an account gets a personal referral code and share link (My Account). A new customer who uses it gets the owner's friend discount at checkout, and once their order is confirmed the referrer automatically earns a voucher or store credit, whichever the owner picked. The owner sees every referral, reward and credit balance in the store admin. Needs Customer accounts. Operator-grantable, default OFF.", group: "Ecommerce" },
  [FEATURES.STORE_BUYER_CONTACT]: { label: "Buyer contact & updates", description: "On every order (website + app), the admin picks where the buyer contacted them (WhatsApp number, or Telegram @username or number), and it is remembered for that buyer's next orders. Each status gets a ready-to-send update message (courier + tracking number once shipped) that opens straight in that chat. Operator-grantable, default OFF.", group: "Ecommerce" },
  [FEATURES.STORE_COURIER_BOOKING]: { label: "Courier booking link", description: "Lets the store owner put a booking / delivery form URL on a courier (Couriers \u2192 edit \u2192 Booking form link, e.g. a Lalamove form). At checkout, picking that courier shows a card linking to the form before the customer places their order; picking any other courier hides it. Not an API integration: nothing is booked or quoted automatically. Operator-grantable, default OFF; inert until a URL is saved.", group: "Ecommerce" },
  [FEATURES.STORE_RECON_VIDEOS]: { label: "Reconstitution videos", description: "A Reconstitution Videos page on the storefront: the store owner pastes tutorial links (YouTube, Vimeo, Facebook, TikTok, Google Drive or an .mp4), connects each to products, and writes safety reminders. Nothing is uploaded or hosted. Each video gets its own share link (/videos/<name>) with a chat preview, and connected products show a \u201cHow to reconstitute\u201d button. Operator-grantable, default OFF; the owner still shows/hides the page.", group: "Catalog" },
  [FEATURES.STORE_PROTOCOL_DETAILS]: { label: "Protocol details per product", description: "Adds structured fields to every protocol guide: short description, general information, step-by-step how to use, precautions / warnings, storage after reconstitution, and an uploaded product photo, on top of the dosage, schedule, reminders, storage and images every protocol already has. Needs the Protocols feature. Operator-grantable, default OFF; when off the extra fields are hidden in the editor and never reach the storefront, but anything already saved is kept for when it is switched back on.", group: "Catalog" },
  [FEATURES.STORE_NEEDLE_CHOICE]: { label: "Needle size choice", description: "Asks the customer at checkout which needle length they want (default 8 mm or 1/2 inch / 13 mm), with the options drawn to scale side by side and labelled in mm and inches, plus an optional real photo. The choice is checked against the store's own options on the server and shows on the order. Operator-grantable, default OFF; inert until the owner switches it on in the store admin.", group: "Ecommerce" },
  [FEATURES.STORE_TRACK_NOTE]: { label: "Delivery note", description: "The Track Order page's delivery-estimates card (region → estimate rows), edited by the store owner in the store admin. Business/Automated exclusive; off locks the editor tile and hides the card. Operator-grantable for legacy Starter stores.", group: "Ecommerce" },
  [FEATURES.STORE_TIMELINE]: { label: "Timeline", description: "An owner-written timeline (e.g. a group-buy schedule: orders open → close → arrives → ships) with the current step highlighted. The store owner edits the steps in the store admin's Timeline editor and picks where it shows: the Track Order page, the hero section, or both. Operator-grantable, default OFF.", group: "Ecommerce" },
  [FEATURES.STORE_VOUCHER_LADDER]: { label: "Voucher ladder", description: "Promo codes the owner marks \"Show in cart\" appear in the cart as spend targets (\"Spend ₱1,200 more for ₱300 off\") with a progress bar, and the best one the cart qualifies for is applied automatically. Operator-grantable, default OFF.", group: "Ecommerce" },
  [FEATURES.STORE_FREE_SHIPPING_THRESHOLD]: { label: "Free shipping over ₱X", description: "Store-wide free shipping once the items subtotal reaches the owner's minimum, with an \"Add ₱X more for free shipping\" bar in the cart. Can be limited to the Sale Campaign. Operator-grantable, default OFF.", group: "Ecommerce" },
  [FEATURES.STORE_SALE_CAMPAIGN]: { label: "Sale campaign (Mega Sale)", description: "One start/end window for an 11.11-style sale: a teaser + live countdown bar across the storefront, and sale prices, promo codes and free shipping marked \"Only during the sale\" switch on and off by themselves. Operator-grantable, default OFF.", group: "Ecommerce" },
  [FEATURES.STORE_CATEGORY_SECTIONS]: { label: "Category sections", description: "The catalog shows every category as its own section on one scrolling page, under a sticky category bar that highlights the category the shopper is viewing (tap a category to jump to it). The store owner arranges the categories and the products inside each category in Admin \u2192 Categories (drag, or move up/down). Classic home layout. Operator-grantable, default OFF. Switching it off restores the filter-chip catalog and keeps the saved arrangement.", group: "Catalog" },
  [FEATURES.MOBILE_SHOP]: { label: "App shopping", description: "Customers sign in to the Pepweb app with their storefront account to browse, order and track their orders. Same checkout and rules as the website. Operator-grantable, default OFF. Chats need App community.", group: "Ecommerce" },
  [FEATURES.MOBILE_COMMUNITY]: { label: "App community", description: "Customers sign in to the Pepweb app with their storefront account and, once the store owner approves them, chat with the store and other members in channels, topics and DMs, and see product drops. Moderated from the app by the owner and staff with the Community module. Operator-grantable, default OFF. Revoking signs every customer out of the app.", group: "Ecommerce" },
  [FEATURES.MOBILE_TRACKER]: { label: "App peptide tracker", description: "A Tracker tab in the Pepweb app: signed-in customers log doses, protocols, vials and daily check-ins, with reminders and injection-site rotation, synced to their account. Tracking only. It never suggests doses. Store owners cannot see anyone's tracker. Needs App shopping or App community. Operator-grantable, default OFF; revoking hides the tab and keeps the data.", group: "Ecommerce" },
  [FEATURES.MOBILE_LIVE_VIEW]: { label: "Live view (app)", description: "App exclusive. See who is on your website and app right now, what they are looking at and who is at checkout. Also included with Sales Analytics.", group: "Ecommerce" },
  [FEATURES.MOBILE_PROMO_PUSH]: { label: "App promo notifications", description: "The store team can send a promo or event notification (titled with the store's name) to app customers who turned on \"Promos & events\". Opt-in only, as the App Store requires; at most 3 a day. Needs App shopping or App community. Operator-grantable, default OFF.", group: "Ecommerce" },
  [FEATURES.MOBILE_TRACKER_GUIDE_IMPORT]: { label: "Tracker: copy from store guide", description: "Lets customers copy one of the store's Protocols into an editable tracker draft (they confirm every number). Needs App peptide tracker and Protocols. Operator-grantable, default OFF.", group: "Ecommerce" },
  [FEATURES.STORE_STAFF_ACCOUNTS]: { label: "Staff Accounts", description: "Owner-managed staff sub-accounts with per-module permissions in the store admin. Included with Business and Automated plans; operator-grantable on Starter. Off hides the Staff Accounts manager and blocks staff sign-in and management.", group: "Ecommerce" },

  [FEATURES.SA_SECTION_REVENUE]: { label: "Revenue analytics", description: "Revenue KPIs, revenue-over-time chart and payment-method breakdown. Needs the Sales Analytics module on.", group: "Sales Analytics" },
  [FEATURES.SA_SECTION_PRODUCTS]: { label: "Product analytics", description: "Items-sold KPI and top products by revenue. Needs the Sales Analytics module on.", group: "Sales Analytics" },
  [FEATURES.SA_SECTION_GROUP_BUYS]: { label: "Group buy analytics", description: "Revenue and order breakdown per group buy. Needs the Sales Analytics module on.", group: "Sales Analytics" },
  [FEATURES.SA_SECTION_CUSTOMERS]: { label: "Customer analytics", description: "Unique vs returning customers and top customers by revenue. Needs the Sales Analytics module on.", group: "Sales Analytics" },
  [FEATURES.SA_REPORT_DAILY]: { label: "Daily reports", description: "Day-by-day sales report table in the analytics view.", group: "Sales Analytics" },
  [FEATURES.SA_REPORT_WEEKLY]: { label: "Weekly reports", description: "Week-by-week sales report table in the analytics view.", group: "Sales Analytics" },
  [FEATURES.SA_REPORT_MONTHLY]: { label: "Monthly reports", description: "Month-by-month sales report table in the analytics view.", group: "Sales Analytics" },
  [FEATURES.SA_EXPORT_EXCEL]: { label: "Excel export", description: "Download the analytics view as an Excel workbook.", group: "Sales Analytics" },
  [FEATURES.SA_EXPORT_PDF]: { label: "PDF export", description: "Print / save the analytics view as a PDF report.", group: "Sales Analytics" },

  [FEATURES.STORE_MY_GROUPBUY_ORDER]: { label: "My Group Buy Order", description: "A storefront page (#my-groupbuy) where a buyer types the email AND phone number they used at checkout and sees their group-buy orders per round: every checkout with its status, one merged item list, and the totals: items, admin fee, shipping, discount, amount paid and balance. Both fields must match (email or phone alone shows nothing), and the lookup is rate-limited. Adds a \u201cMy Group Buy Order\u201d nav link and a \u201cView my order\u201d link on the group-buy page. No customer account needed. Operator-grantable, default OFF.", group: "Group Buy" },
  [FEATURES.GB_MODULE]: { label: "Group buy system", description: "Master switch for the Group Buy module: the store admin's Group Buys manager and order attribution. Off hides everything group-buy.", group: "Group Buy" },
  [FEATURES.GB_CREATE]: { label: "Create group buys", description: "Lets the store owner open new group buys.", group: "Group Buy" },
  [FEATURES.GB_EDIT]: { label: "Edit group buys", description: "Lets the store owner change a group buy's details, window and status.", group: "Group Buy" },
  [FEATURES.GB_DUPLICATE]: { label: "Duplicate group buys", description: "One-click copy of an existing group buy as a new draft.", group: "Group Buy" },
  [FEATURES.GB_ARCHIVE]: { label: "Archive group buys", description: "Lets the store owner archive finished group buys (kept for records, hidden from active lists).", group: "Group Buy" },
  [FEATURES.GB_SCHEDULED]: { label: "Scheduled group buys", description: "Group buys can be scheduled with a start date and go live automatically.", group: "Group Buy" },
  [FEATURES.GB_PRODUCT_ASSIGNMENT]: { label: "Product assignment", description: "Assign specific products to each group buy; unassigned products fall outside it.", group: "Group Buy" },
  [FEATURES.GB_SUPPLIER_REPORTS]: { label: "Supplier reports", description: "Aggregated per-product order quantities for a group buy, the list to send the supplier.", group: "Group Buy" },
  [FEATURES.GB_RULES]: { label: "Group buy rules engine", description: "Order rules for group buys: admin fee (fixed/percentage), per-product and total vial minimums, bac water limits, cart & checkout validation.", group: "Group Buy" },
  [FEATURES.GB_TWO_WAYS_HOME]: { label: '"Two ways to order" home', description: "Storefront home becomes the on-hand + live group-buy split (ships-now list plus a live-round card with per-item savings). White-label: uses the tenant's theme colours. Default off.", group: "Group Buy" },
  [FEATURES.GB_REPORT_EXCEL]: { label: "Excel export", description: "Download group-buy reports as Excel (.xlsx) workbooks. Applies when Supplier reports is on.", group: "Group Buy" },
  [FEATURES.GB_REPORT_CSV]: { label: "CSV export", description: "Download group-buy reports as CSV files. Applies when Supplier reports is on.", group: "Group Buy" },
  [FEATURES.GB_REPORT_PDF]: { label: "PDF export", description: "Download group-buy reports as print-ready PDFs. Applies when Supplier reports is on.", group: "Group Buy" },
  [FEATURES.GB_REPORT_AUTO_ON_CLOSE]: { label: "Auto report on close", description: "Generate the report automatically the moment a group buy closes.", group: "Group Buy" },
  [FEATURES.GB_BUNUAN]: { label: "Bunuan (fill the kits)", description: "After a round's Open phase, only variations with an unfinished kit stay buyable, capped at exactly the vials each kit still needs. Closes by itself when every kit fills.", group: "Group Buy" },
  [FEATURES.GB_LIGWAK]: { label: "Ligwak (leftover vials)", description: "After a round closes, the vials that don't make a full kit are suggested for cancellation; the admin decides each line and locks, which re-totals the orders.", group: "Group Buy" },
  [FEATURES.GB_PAID_ACCESS]: { label: "Paid group-buy access", description: "Customers pay a join fee per group buy (receipt + reference) and wait for admin approval before they can see the round or order.", group: "Group Buy" },
  [FEATURES.GB_REPORT_CUSTOMER_BREAKDOWN]: { label: "Customer breakdown", description: "Reports include a per-customer section: each customer's items, quantities and totals.", group: "Group Buy" },
  [FEATURES.GB_REPORT_PRODUCT_BREAKDOWN]: { label: "Product breakdown", description: "Reports include a per-product section: units sold, order count and revenue per product.", group: "Group Buy" },
  [FEATURES.GB_REPORT_SUPPLIER_SUMMARY]: { label: "Supplier summary", description: "Reports include the consolidated order list for the supplier: aggregate quantity per product.", group: "Group Buy" },

  [FEATURES.NOTIFY_EMAIL]: { label: "Email notifications", description: "Transactional order emails to customers.", group: "Notifications" },
  [FEATURES.NOTIFY_TELEGRAM]: { label: "Telegram notifications", description: "Order alerts pushed to a Telegram channel.", group: "Notifications" },
  [FEATURES.NOTIFY_ADMIN_ORDER]: { label: "Admin order-alert email", description: "Emails the store owner “you received an order” on every new order, via the tenant's PostHog Messaging. The recipient address is set by the store owner in the store admin. Off hides the setting and stops the alert.", group: "Notifications" },

  [FEATURES.ANALYTICS_POSTHOG]: { label: "PostHog analytics", description: "Per-tenant PostHog product analytics.", group: "Growth & Automation" },
  [FEATURES.ANALYTICS_DASHBOARD]: { label: "Analytics dashboard", description: "In-app analytics dashboard.", group: "Growth & Automation" },
  [FEATURES.BEHAVIOR_TRACKING]: { label: "Behavior tracking", description: "Session and behavior capture.", group: "Growth & Automation" },
  [FEATURES.EVENT_TRACKING]: { label: "Event tracking", description: "Custom event taxonomy capture.", group: "Growth & Automation" },
  [FEATURES.AUTOMATION_WORKFLOWS]: { label: "Automation workflows", description: "Durable Inngest workflows.", group: "Growth & Automation" },
  [FEATURES.AUTOMATION_ABANDONED_CART]: { label: "Abandoned cart recovery", description: "Automated abandoned-cart sequence.", group: "Growth & Automation" },
  [FEATURES.AUTOMATION_JOURNEYS]: { label: "Customer journeys", description: "Multi-step lifecycle journeys.", group: "Growth & Automation" },
  [FEATURES.EMAIL_AUTOMATION]: { label: "Email automation", description: "Triggered marketing email flows.", group: "Growth & Automation" },
  [FEATURES.MARKETING_AUTOMATION]: { label: "Marketing automation", description: "Campaigns and segmentation.", group: "Growth & Automation" },

  [FEATURES.INTEGRATIONS]: { label: "Third-party integrations", description: "Connect external services.", group: "Integrations" },
};
