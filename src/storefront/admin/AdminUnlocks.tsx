"use client";

import { useEffect, useState } from "react";
import { useStore } from "../store";
import { formatPesos } from "@/lib/admin/plans";
import {
  getUnlockContextAction,
  submitFeatureUnlockAction,
  type UnlockContext,
  type UnlockSubmitted,
} from "@/actions/feature-unlock";
import { uploadStorefrontImageAction } from "@/actions/media";
import type { UnlockOffer } from "@/lib/features/unlock-offers";
import { UnlockCard } from "./UnlockCard";

/**
 * Unlock Features: the locked (blurred) features that fit THIS store, each
 * with a one-time price. Pay one of the platform's accounts, tap "I've paid",
 * then send the prefilled WhatsApp message with the proof. The feature turns
 * on once the platform approves it (Super Admin → Upgrades). Owner-only.
 */
type Props = {
  initialKey?: string;
  onBack: () => void;
};

type Step =
  | { kind: "list" }
  | { kind: "pay"; offer: UnlockOffer }
  | { kind: "done"; offer: UnlockOffer; handoff: UnlockSubmitted };

export function AdminUnlocks({ initialKey, onBack }: Props) {
  const [ctx, setCtx] = useState<UnlockContext | null>(null);
  const [loadError, setLoadError] = useState("");
  const [step, setStep] = useState<Step>({ kind: "list" });

  useEffect(() => {
    let cancelled = false;
    getUnlockContextAction().then((res) => {
      if (cancelled) return;
      if ("error" in res) return setLoadError(res.error);
      setCtx(res);
      const preselected = res.offers.find((o) => o.key === initialKey && !o.pending);
      if (preselected) setStep({ kind: "pay", offer: preselected });
    });
    return () => {
      cancelled = true;
    };
  }, [initialKey]);

  const back = step.kind === "list" ? onBack : () => setStep({ kind: "list" });

  return (
    <div className="admin">
      <main className="admin__inner admin-upgrade adm-unlock">
        <button className="admin-upgrade__back" onClick={back}>
          ← Back
        </button>
        <h1 className="admin-upgrade__title">Unlock Features</h1>

        {loadError && <div className="admin-card admin-upgrade__note">{loadError}</div>}
        {!ctx && !loadError && <div className="admin-card admin-upgrade__note">Finding features for your store…</div>}

        {ctx && step.kind === "list" && (
          <OfferList ctx={ctx} onPick={(offer) => setStep({ kind: "pay", offer })} />
        )}
        {ctx && step.kind === "pay" && (
          <PayStep
            ctx={ctx}
            offer={step.offer}
            onPaid={(handoff) => setStep({ kind: "done", offer: step.offer, handoff })}
          />
        )}
        {ctx && step.kind === "done" && <DoneStep offer={step.offer} handoff={step.handoff} />}
      </main>
    </div>
  );
}

function OfferList({ ctx, onPick }: { ctx: UnlockContext; onPick: (o: UnlockOffer) => void }) {
  if (ctx.offers.length === 0) {
    return (
      <div className="admin-card">
        <p className="admin-upgrade__lede">
          <b>You're all set.</b> Your store already has every feature that fits how you sell right now.
          As your store grows we'll suggest more here.
        </p>
      </div>
    );
  }
  return (
    <>
      <p className="admin-upgrade__note">
        Picked for your store based on how you sell. Pay once, keep it for good.
      </p>
      <div className="adm-unlock__grid">
        {ctx.offers.map((offer) => (
          <UnlockCard key={offer.key} offer={offer} onUnlock={() => onPick(offer)} />
        ))}
      </div>
    </>
  );
}

function PayStep({ ctx, offer, onPaid }: { ctx: UnlockContext; offer: UnlockOffer; onPaid: (handoff: UnlockSubmitted) => void }) {
  const { toast } = useStore();
  const [method, setMethod] = useState(ctx.methods[0]?.method ?? "");
  const [proofUrl, setProofUrl] = useState("");
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const handleProof = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    const form = new FormData();
    form.append("file", file);
    const res = await uploadStorefrontImageAction(form);
    setUploading(false);
    if ("error" in res) return toast(res.error);
    setProofUrl(res.url);
  };

  const handlePaid = async () => {
    setSubmitting(true);
    const res = await submitFeatureUnlockAction({ key: offer.key, payMethod: method, proofUrl });
    setSubmitting(false);
    if ("error" in res) return toast(res.error);
    onPaid(res);
  };

  return (
    <div className="admin-upgrade__grid">
      <div className="admin-card">
        <h2 className="admin-card__title">{offer.label}</h2>
        <p className="admin-upgrade__note">{offer.reason}</p>
        <div className="admin-upgrade__due">
          <span>One-time payment</span>
          <span className="admin-upgrade__due-amt">{formatPesos(offer.priceCents)}</span>
        </div>
        <p className="admin-upgrade__note">No monthly fee. Once we confirm your payment it stays on for good.</p>
      </div>

      <div className="admin-card">
        <h2 className="admin-card__title">1. Pay to any of these</h2>
        {ctx.methods.length === 0 && (
          <p className="admin-upgrade__note">Message us on WhatsApp at {ctx.whatsappDisplay} for payment details.</p>
        )}
        {ctx.methods.map((m) => (
          <label key={m.id} className={`admin-upgrade__method${method === m.method ? " is-active" : ""}`}>
            <input type="radio" name="unlock-method" checked={method === m.method} onChange={() => setMethod(m.method)} />
            <span className="admin-upgrade__method-body">
              <b>{m.method}</b>
              <span className="admin-upgrade__note">
                {m.account} {m.number && `· ${m.number}`} {m.note && `· ${m.note}`}
              </span>
              {method === m.method && m.qrUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img className="admin-upgrade__qr" src={m.qrUrl} alt={`${m.method} QR code`} />
              )}
            </span>
          </label>
        ))}

        <h2 className="admin-card__title">2. Proof of payment (optional)</h2>
        <div className="admin-upgrade__proof">
          <label className="admin-upgrade__proof-label" htmlFor="unlock-proof">
            Upload your receipt here, or send it on WhatsApp in the next step
          </label>
          <input id="unlock-proof" type="file" accept="image/*" onChange={(e) => handleProof(e.target.files?.[0])} />
          {uploading && <span className="admin-upgrade__note">Uploading…</span>}
          {proofUrl && !uploading && (
            // eslint-disable-next-line @next/next/no-img-element
            <img className="admin-upgrade__qr" src={proofUrl} alt="Your proof of payment" />
          )}
        </div>

        <button
          className="admin-upgrade__pay"
          disabled={submitting || uploading || (!method && ctx.methods.length > 0)}
          onClick={handlePaid}
        >
          {submitting ? "Sending…" : `I've paid ${formatPesos(offer.priceCents)}`}
        </button>
      </div>
    </div>
  );
}

function DoneStep({ offer, handoff }: { offer: UnlockOffer; handoff: UnlockSubmitted }) {
  const { toast } = useStore();
  const message = handoff.whatsappMessage;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(message);
      toast("Message copied.");
    } catch {
      toast("Couldn't copy. Select the text and copy it instead.");
    }
  };

  return (
    <div className="admin-card adm-unlock__done">
      <h2 className="admin-card__title">Last step: send us your proof on WhatsApp</h2>
      <p className="admin-upgrade__note">
        Copy this message, send it to {handoff.whatsappDisplay} on WhatsApp and attach your receipt.
        We'll switch on <b>{offer.label}</b> as soon as we confirm it.
      </p>
      <textarea className="adm-unlock__message" readOnly value={message} rows={5} aria-label="Message to send" />
      <div className="adm-unlock__actions">
        <button type="button" className="adm-btn" onClick={copy}>
          Copy message
        </button>
        <a className="adm-btn adm-btn--primary" href={handoff.whatsappUrl} target="_blank" rel="noopener noreferrer">
          Open WhatsApp
        </a>
      </div>
    </div>
  );
}

/**
 * Dashboard strip: up to 3 locked features picked for this store. Renders
 * nothing while loading, on error, or when there is nothing to offer, so the
 * dashboard never shows an empty upsell. Owner-only (the action refuses staff).
 */
export function UnlockSuggestionsPanel({ onUnlock, onSeeAll }: { onUnlock: (key: string) => void; onSeeAll: () => void }) {
  const [offers, setOffers] = useState<UnlockOffer[]>([]);

  useEffect(() => {
    let cancelled = false;
    getUnlockContextAction(SUGGESTION_COUNT).then((res) => {
      if (!cancelled && !("error" in res)) setOffers(res.offers);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  if (offers.length === 0) return null;
  return (
    <section className="adm-panel adm-unlock-panel" aria-labelledby="adm-unlock-heading">
      <div className="adm-unlock-panel__head">
        <h2 id="adm-unlock-heading" className="adm-panel__title">Recommended for your store</h2>
        <button type="button" className="adm-unlock-panel__all" onClick={onSeeAll}>
          See all
        </button>
      </div>
      <div className="adm-unlock-panel__list">
        {offers.map((offer) => (
          <UnlockCard key={offer.key} offer={offer} compact onUnlock={() => onUnlock(offer.key)} />
        ))}
      </div>
    </section>
  );
}

const SUGGESTION_COUNT = 3;
