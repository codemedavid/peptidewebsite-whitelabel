// The order message a customer sends to the store's chat, as an editable
// template. Persisted in branding.config.orderMessage and edited by the operator
// in Tenant Settings → Order message. A blank body keeps the built-in message
// (formatOrderMessage / buildOrderMessage), so no store changes until it is set.
//
// Pure (no server-only, no React) so the editor preview, the save action and the
// Order Confirmed page all normalize and render identically. The values come
// from the stored order in order-message.ts.

export type OrderMessageConfig = {
  /** The whole message. Blank = the built-in message. */
  body: string;
  /** One product, repeated for every line of the order where `{items}` sits. */
  item: string;
  /** Leave an empty line between products. */
  itemGap: boolean;
  /** Said in place of the fee and grand total while the fee isn't known yet. */
  pending: string;
};

export const ORDER_MESSAGE_LIMITS = { body: 3000, item: 400, pending: 60 } as const;

export type OrderMessageToken = { token: string; label: string };
export type OrderMessageTokenGroup = { title: string; tokens: readonly OrderMessageToken[] };

/** Everything the main message can fill in, grouped the way the editor shows it. */
export const ORDER_MESSAGE_TOKENS: readonly OrderMessageTokenGroup[] = [
  {
    title: "Order",
    tokens: [
      { token: "store_name", label: "Store name" },
      { token: "order_number", label: "Order number" },
      { token: "order_date", label: "Order date" },
      { token: "order_time", label: "Order time" },
      { token: "items", label: "Products ordered" },
      { token: "customer_note", label: "Customer note" },
      { token: "needle", label: "Needle size" },
    ],
  },
  {
    title: "Customer",
    tokens: [
      { token: "name", label: "Name" },
      { token: "phone", label: "Phone" },
      { token: "email", label: "Email" },
      { token: "whatsapp", label: "WhatsApp number" },
      { token: "whatsapp_name", label: "WhatsApp name" },
    ],
  },
  {
    title: "Shipping",
    tokens: [
      { token: "address", label: "Street address" },
      { token: "barangay", label: "Barangay" },
      { token: "city", label: "City" },
      { token: "province", label: "Province" },
      { token: "postal", label: "Postal code" },
      { token: "country", label: "Country" },
      { token: "courier", label: "Courier (full name)" },
      { token: "courier_short", label: "Courier (short name)" },
      { token: "shipping_area", label: "Shipping area" },
    ],
  },
  {
    title: "Pricing",
    tokens: [
      { token: "product_total", label: "Product total" },
      { token: "discount", label: "Discount amount" },
      { token: "discount_code", label: "Discount code" },
      { token: "shipping_fee", label: "Shipping fee" },
      { token: "admin_fee", label: "Admin fee" },
      { token: "admin_fee_label", label: "Admin fee name" },
      { token: "payment_fee", label: "Processing fee" },
      { token: "payment_fee_label", label: "Processing fee name" },
      { token: "grand_total", label: "Grand total" },
      { token: "total_before_shipping", label: "Total before shipping" },
    ],
  },
  {
    title: "Payment and contact",
    tokens: [
      { token: "payment_method", label: "Payment method" },
      { token: "payment_account", label: "Account number" },
      { token: "payment_account_name", label: "Account name" },
      { token: "contact_method", label: "Chat app" },
      { token: "contact_link", label: "Chat link" },
    ],
  },
];

/** What one product line can fill in. */
export const ORDER_ITEM_TOKENS: readonly OrderMessageToken[] = [
  { token: "item_name", label: "Product name" },
  { token: "item_qty", label: "Quantity" },
  { token: "item_price", label: "Price each" },
  { token: "item_total", label: "Line total" },
  { token: "item_purity", label: "Purity" },
];

/** The sectioned message with headings (first written for The Peppy Lab). It
 *  names no store, so any tenant can start from it. */
export const DETAILED_ORDER_MESSAGE: OrderMessageConfig = {
  body: `✨{store_name} - NEW ORDER

📅 ORDER DATE & TIME
{order_date} at {order_time}

🔖 ORDER NUMBER
{order_number}

👤 CUSTOMER INFORMATION
Name: {name}
Phone: {phone}
Email: {email}
WhatsApp: {whatsapp}

📦 SHIPPING ADDRESS
{address}
Brgy. {barangay}
{city}, {province} {postal}
Courier: {courier_short}

🛒 ORDER DETAILS
{items}

📝 CUSTOMER NOTE
{customer_note}

💰 PRICING
Product Total: {product_total}
Discount ({discount_code}): -{discount}
Shipping Fee: {shipping_fee} ({shipping_area})
{admin_fee_label}: {admin_fee}
{payment_fee_label}: {payment_fee}
Grand Total: {grand_total}

💳 PAYMENT METHOD
{payment_method}
Account: {payment_account}

📸 PROOF OF PAYMENT
Please attach your payment screenshot when sending this message.

📱 CONTACT METHOD
{contact_method}: {contact_link}

📋 ORDER NUMBER: #{order_number}

Please confirm this order. Thank you!`,
  item: `• {item_name} x{item_qty} - {item_total}
  Purity: {item_purity}`,
  itemGap: true,
  pending: "To be discussed",
};

/** The built-in message: nothing custom, with a sensible product line ready. */
export const STANDARD_ORDER_MESSAGE: OrderMessageConfig = { ...DETAILED_ORDER_MESSAGE, body: "" };

const TOKEN_RE = /\{([a-z_]+)\}/g;

const text = (v: unknown, max: number): string =>
  typeof v === "string" ? v.replace(/\r\n?/g, "\n").slice(0, max).trimEnd() : "";

/** Coerce an untrusted/absent config value. Blank parts fall back to defaults,
 *  except the body, where blank means "use the built-in message". */
export function normalizeOrderMessage(input: unknown): OrderMessageConfig {
  const x = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const body = text(x.body, ORDER_MESSAGE_LIMITS.body);
  return {
    body: body.trim() ? body : "",
    item: text(x.item, ORDER_MESSAGE_LIMITS.item) || STANDARD_ORDER_MESSAGE.item,
    itemGap: x.itemGap === undefined ? STANDARD_ORDER_MESSAGE.itemGap : x.itemGap === true,
    pending: text(x.pending, ORDER_MESSAGE_LIMITS.pending).trim() || STANDARD_ORDER_MESSAGE.pending,
  };
}

export function hasCustomOrderMessage(config: OrderMessageConfig): boolean {
  return config.body.trim() !== "";
}

/** Placeholders that will print as typed because nothing fills them in. */
export function unknownTokens(template: string, part: "body" | "item"): string[] {
  const known = new Set(
    (part === "item" ? ORDER_ITEM_TOKENS : ORDER_MESSAGE_TOKENS.flatMap((g) => g.tokens)).map((t) => t.token),
  );
  const braces = template.match(/\{[^{}\n]*\}/g) ?? [];
  return [...new Set(braces.filter((b) => !known.has(b.slice(1, -1))))];
}

/** Clean the punctuation a blank placeholder leaves behind: "()" and ", ,".
 *  Runs on the template, before any value goes in, so it can never touch what
 *  the customer typed. Indentation is kept. */
function tidy(line: string): string {
  const indent = line.match(/^\s*/)?.[0] ?? "";
  const rest = line
    .slice(indent.length)
    .replace(/\(\s*\)|\[\s*\]/g, "")
    .replace(/\s+([,:])/g, "$1")
    .replace(/,(\s*,)+/g, ",")
    .replace(/ {2,}/g, " ")
    .replace(/^,\s*|,?\s*$/g, "");
  return indent + rest;
}

/**
 * Fill a template in. A line whose placeholders are all blank is left out, and a
 * section (text between empty lines) whose details are all blank goes with its
 * heading, so an order with no discount or note never shows an empty label.
 */
export function renderTemplate(template: string, values: Record<string, string>): string {
  const isBlank = (key: string) => key in values && !values[key]?.trim();

  const renderLine = (line: string): { out: string; filled: boolean } | null => {
    const keys = [...line.matchAll(TOKEN_RE)].map((m) => m[1]);
    if (keys.length > 0 && keys.every(isBlank)) return null;
    const ready = keys.some(isBlank)
      ? tidy(line.replace(TOKEN_RE, (whole, key: string) => (isBlank(key) ? "" : whole)))
      : line;
    return {
      out: ready.replace(TOKEN_RE, (whole, key: string) => values[key] ?? whole),
      filled: keys.length > 0,
    };
  };

  return template
    .split(/\n[ \t]*\n/)
    .flatMap((section) => {
      const lines = section.split("\n").map(renderLine);
      const kept = lines.filter((l) => l !== null);
      const onlyHeadingLeft = kept.length < lines.length && !kept.some((l) => l.filled);
      return onlyHeadingLeft ? [] : [kept.map((l) => l.out).join("\n")];
    })
    .join("\n\n");
}
