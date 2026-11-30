"use client";

import { formatPesos } from "@/lib/admin/plans";
import type { UnlockOffer, UnlockPreview } from "@/lib/features/unlock-offers";

/**
 * One locked feature: a blurred mock of what it looks like, a lock, the
 * store-specific reason and the one-time price. Presentational only.
 */
type Props = {
  offer: UnlockOffer;
  onUnlock: () => void;
  compact?: boolean;
};

export function UnlockCard({ offer, onUnlock, compact = false }: Props) {
  const cta = offer.pending ? "Payment in review" : `Unlock for ${formatPesos(offer.priceCents)}`;
  return (
    <article className={`adm-unlock-card${compact ? " adm-unlock-card--compact" : ""}`}>
      <div className="adm-unlock-card__preview" aria-hidden="true">
        <PreviewMock kind={offer.preview} />
        <span className="adm-unlock-card__lock">🔒</span>
      </div>
      <div className="adm-unlock-card__body">
        {offer.bestFit && <span className="adm-unlock-card__fit">Best fit for your store</span>}
        <h3 className="adm-unlock-card__title">{offer.label}</h3>
        <p className="adm-unlock-card__reason">{offer.reason}</p>
        <button
          type="button"
          className="adm-btn adm-btn--primary adm-btn--block"
          disabled={offer.pending}
          onClick={onUnlock}
        >
          {cta}
        </button>
      </div>
    </article>
  );
}

/** A fake, blurred glimpse of the feature. Pure decoration. */
function PreviewMock({ kind }: { kind: UnlockPreview }) {
  if (kind === "chart") {
    return (
      <div className="adm-unlock-mock adm-unlock-mock--chart">
        {[40, 65, 50, 85, 70, 95, 60].map((h, i) => (
          <span key={i} style={{ height: `${h}%` }} />
        ))}
      </div>
    );
  }
  if (kind === "calendar") {
    return (
      <div className="adm-unlock-mock adm-unlock-mock--calendar">
        {Array.from({ length: 14 }, (_, i) => (
          <span key={i} className={i % 5 === 2 ? "is-on" : ""} />
        ))}
      </div>
    );
  }
  if (kind === "chat") {
    return (
      <div className="adm-unlock-mock adm-unlock-mock--chat">
        <span />
        <span className="is-me" />
        <span />
      </div>
    );
  }
  if (kind === "badge") {
    return (
      <div className="adm-unlock-mock adm-unlock-mock--badge">
        <span />
        <span />
      </div>
    );
  }
  return (
    <div className="adm-unlock-mock adm-unlock-mock--list">
      <span />
      <span />
      <span />
      <span />
    </div>
  );
}
