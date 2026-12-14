"use client";
import "./order-message-editor.css";

// Tenant Settings → Order message: the text a customer sends to the store's chat
// after checking out (lib/storefront/order-message-template). Presentational:
// TenantSettingsView owns the saved value, dirty tracking and save. The preview
// is the real composer run on a sample order with this store's own settings.

import { useRef, useState } from "react";
import { Ic } from "@/components/admin/shell/primitives";
import type { ContactChannel } from "@/storefront/types";
import {
  DETAILED_ORDER_MESSAGE,
  ORDER_ITEM_TOKENS,
  ORDER_MESSAGE_LIMITS,
  ORDER_MESSAGE_TOKENS,
  hasCustomOrderMessage,
  unknownTokens,
  type OrderMessageConfig,
  type OrderMessageToken,
} from "@/lib/storefront/order-message-template";
import {
  previewOrderMessage,
  sampleShippingOptions,
  type OrderMessageSampleStore,
  type SampleShipping,
} from "@/lib/storefront/order-message-sample";

const SHIPPING_LABELS: Record<SampleShipping, string> = {
  fee: "Set shipping fee",
  pending: "Fee not known yet",
};

type Props = {
  value: OrderMessageConfig;
  onChange: (next: OrderMessageConfig) => void;
  storeName: string;
  orderNumber: string;
  /** The first chat app that is turned on; its link appears in the preview. */
  channel?: ContactChannel;
  sample: OrderMessageSampleStore;
};

export function OrderMessageEditor({ value, onChange, storeName, orderNumber, channel, sample }: Props) {
  const [isCustom, setIsCustom] = useState(hasCustomOrderMessage(value));
  // What was typed before switching to Standard, so switching back restores it.
  const draft = useRef(value.body);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const itemRef = useRef<HTMLTextAreaElement>(null);

  const shippingOptions = sampleShippingOptions(sample);
  const [shipping, setShipping] = useState<SampleShipping | undefined>(shippingOptions[0]);

  const switchToStandard = () => {
    if (!isCustom) return;
    draft.current = value.body;
    setIsCustom(false);
    onChange({ ...value, body: "" });
  };
  const switchToCustom = () => {
    if (isCustom) return;
    setIsCustom(true);
    onChange({ ...value, body: draft.current || DETAILED_ORDER_MESSAGE.body });
  };

  const insert = (part: "body" | "item", token: string) => {
    const field = part === "body" ? bodyRef.current : itemRef.current;
    const current = value[part];
    const start = field?.selectionStart ?? current.length;
    const end = field?.selectionEnd ?? start;
    const text = `{${token}}`;
    const next = current.slice(0, start) + text + current.slice(end);
    if (next.length > ORDER_MESSAGE_LIMITS[part]) return;
    onChange({ ...value, [part]: next });
    // After React writes the new value, put the cursor right behind the insert.
    requestAnimationFrame(() => {
      field?.focus({ preventScroll: true });
      field?.setSelectionRange(start + text.length, start + text.length);
    });
  };

  const unknown = isCustom ? [...unknownTokens(value.body, "body"), ...unknownTokens(value.item, "item")] : [];
  const preview = previewOrderMessage(value, sample, { storeName, orderNumber, channel, shipping });

  return (
    <div className="omsg">
      <div className="omsg-mode seg" role="group" aria-label="Which order message to use">
        <button type="button" className={`seg-item${isCustom ? "" : " active"}`} aria-pressed={!isCustom} onClick={switchToStandard}>
          Standard message
        </button>
        <button type="button" className={`seg-item${isCustom ? " active" : ""}`} aria-pressed={isCustom} onClick={switchToCustom}>
          Custom message
        </button>
      </div>

      <div className="omsg-grid">
        <div className="omsg-edit">
          {isCustom ? (
            <>
              <div className="set-field">
                <label className="set-sublabel" htmlFor="omsg-body">Message</label>
                <textarea
                  id="omsg-body"
                  ref={bodyRef}
                  className="input omsg-text omsg-text--body"
                  value={value.body}
                  maxLength={ORDER_MESSAGE_LIMITS.body}
                  spellCheck={false}
                  placeholder="Blank uses the standard message"
                  onChange={(e) => onChange({ ...value, body: e.target.value })}
                />
                <div className="omsg-under">
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={value.body === DETAILED_ORDER_MESSAGE.body}
                    onClick={() => onChange({ ...value, body: DETAILED_ORDER_MESSAGE.body })}
                  >
                    Start over from the template
                  </button>
                  <span className="set-counter">{value.body.length}/{ORDER_MESSAGE_LIMITS.body}</span>
                </div>
              </div>

              <div className="omsg-tokens">
                <p className="set-help">
                  Tap a detail to add it where your cursor is. A line is left out when the order has nothing to fill it with.
                </p>
                {ORDER_MESSAGE_TOKENS.map((group) => (
                  <TokenRow key={group.title} title={group.title} tokens={group.tokens} onPick={(t) => insert("body", t)} />
                ))}
              </div>

              <div className="set-field">
                <label className="set-sublabel" htmlFor="omsg-item">Each product</label>
                <span className="set-help">
                  Repeated for every product, where <code>{"{items}"}</code> sits in the message.
                </span>
                <textarea
                  id="omsg-item"
                  ref={itemRef}
                  className="input omsg-text omsg-text--item"
                  value={value.item}
                  maxLength={ORDER_MESSAGE_LIMITS.item}
                  spellCheck={false}
                  onChange={(e) => onChange({ ...value, item: e.target.value })}
                />
                <TokenRow tokens={ORDER_ITEM_TOKENS} onPick={(t) => insert("item", t)} />
                <label className="omsg-check">
                  <input
                    type="checkbox"
                    checked={value.itemGap}
                    onChange={(e) => onChange({ ...value, itemGap: e.target.checked })}
                  />
                  Empty line between products
                </label>
              </div>

              <div className="set-field">
                <label className="set-sublabel" htmlFor="omsg-pending">When the shipping fee isn&apos;t known yet</label>
                <span className="set-help">
                  Replaces the shipping fee and grand total for couriers with no set fee, such as Lalamove.
                </span>
                <input
                  id="omsg-pending"
                  className="input"
                  value={value.pending}
                  maxLength={ORDER_MESSAGE_LIMITS.pending}
                  placeholder={DETAILED_ORDER_MESSAGE.pending}
                  onChange={(e) => onChange({ ...value, pending: e.target.value })}
                />
              </div>

              {unknown.length > 0 && (
                <div className="set-notice" role="status">
                  <Ic.AlertCircle />
                  <span>
                    <b>{unknown.join(", ")}</b> isn&apos;t a detail we can fill in, so customers will see it exactly as typed.
                  </span>
                </div>
              )}
            </>
          ) : (
            <p className="omsg-standard">
              This store sends the standard order message shown in the preview. Switch to Custom message to write your own
              wording, headings and layout.
            </p>
          )}
        </div>

        <div className="omsg-preview">
          <div className="omsg-preview-head">
            <span className="set-sublabel">Preview with a sample order</span>
            {shippingOptions.length > 1 && (
              <div className="seg" role="group" aria-label="Sample shipping">
                {shippingOptions.map((o) => (
                  <button
                    key={o}
                    type="button"
                    className={`seg-item${shipping === o ? " active" : ""}`}
                    aria-pressed={shipping === o}
                    onClick={() => setShipping(o)}
                  >
                    {SHIPPING_LABELS[o]}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="omsg-chat" tabIndex={0} role="region" aria-label="Order message preview">
            <div className="omsg-bubble">{preview}</div>
          </div>
        </div>
      </div>
    </div>
  );
}

function TokenRow({
  title,
  tokens,
  onPick,
}: {
  title?: string;
  tokens: readonly OrderMessageToken[];
  onPick: (token: string) => void;
}) {
  return (
    <div className="omsg-token-group">
      {title && <span className="omsg-token-title">{title}</span>}
      <div className="omsg-token-list">
        {tokens.map(({ token, label }) => (
          <button key={token} type="button" className="omsg-token" title={`{${token}}`} onClick={() => onPick(token)}>
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}
