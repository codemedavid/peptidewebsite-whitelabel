"use client";

// My Account → "Invite friends": the shopper's personal referral code, share
// link, what their friends get, and the rewards they've earned (vouchers and
// store credit). Shown only while the store's program is live
// (brand.referralsLive); the data comes from getMyReferralAction.

import { useEffect, useRef, useState } from "react";

import type { Brand } from "../types";
import { getMyReferralAction, type MyReferralResult } from "@/actions/referrals";
import {
  friendOfferText,
  type ReferralProgram,
  referralShareMessage,
  referralShareUrl,
  rewardOfferText,
  STORE_CREDIT_CODE,
} from "@/lib/storefront/referrals";
import "./referral-card.css";

const COPIED_MS = 1800;

interface ReferralCardProps {
  brand: Brand;
}

export function ReferralCard({ brand }: ReferralCardProps) {
  const [res, setRes] = useState<MyReferralResult | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  // What screen readers hear after a copy ("Code copied", "Couldn't copy").
  const [announce, setAnnounce] = useState("");
  const copyTimer = useRef<number | undefined>(undefined);
  const currency = brand.currency || "";
  const money = (n: number) => `${currency}${n.toLocaleString()}`;

  useEffect(() => {
    let alive = true;
    getMyReferralAction()
      .then((r) => alive && setRes(r))
      .catch(() => alive && setRes({ error: "Couldn't load your referral details." }));
    return () => {
      alive = false;
      window.clearTimeout(copyTimer.current);
    };
  }, []);

  const copy = async (key: string, text: string, what: string) => {
    window.clearTimeout(copyTimer.current);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      setAnnounce(`${what} copied`);
    } catch {
      // Clipboard is blocked in some in-app browsers: say so, don't pretend.
      setCopied(`fail:${key}`);
      setAnnounce(`Couldn't copy. Press and hold to copy instead.`);
    }
    copyTimer.current = window.setTimeout(() => setCopied(null), COPIED_MS);
  };
  const copyLabel = (key: string, idle: string) =>
    copied === key ? "Copied" : copied === `fail:${key}` ? "Couldn't copy" : idle;

  if (!res) return <section className="acct-card rfc rfc--loading" aria-busy="true" aria-label="Loading your referral code" />;
  if ("error" in res) {
    return (
      <section className="acct-card rfc">
        <h2 className="acct-section__title">Invite friends</h2>
        <p className="rfc__muted" role="alert">{res.error}</p>
      </section>
    );
  }

  const { program, summary, live } = res;
  const url = summary.code && typeof window !== "undefined" ? referralShareUrl(window.location.origin, summary.code) : "";
  const message = url ? referralShareMessage(brand.name ?? "", program, currency, url) : "";
  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";

  return (
    <section className="acct-card rfc" aria-labelledby="rfc-h">
      <p className="rfc__eyebrow">Invite friends</p>
      <h2 id="rfc-h" className="acct-section__title">
        Give {friendOfferText(program, currency)}, get {rewardOfferText(program, currency)}
      </h2>
      <p className="rfc__muted">
        Friends get {friendOfferText(program, currency)} their first order with your code. You earn{" "}
        {rewardOfferText(program, currency)} once their order is {program.rewardOn === "delivered" ? "delivered" : "confirmed"}.
      </p>

      {live && summary.code ? (
        <>
          <div className="rfc__code">
            <span className="rfc__code-text">
              <span className="sr-only">Your referral code: </span>
              {summary.code}
            </span>
            <button type="button" className="rfc__copy" aria-label={`Copy your code ${summary.code}`}
              onClick={() => void copy("code", summary.code ?? "", "Code")}>
              {copyLabel("code", "Copy")}
            </button>
          </div>
          <div className="rfc__actions">
            <button type="button" className="btn btn-primary rfc__btn" onClick={() => void copy("link", url, "Invite link")}>
              {copyLabel("link", "Copy invite link")}
            </button>
            {canShare && (
              <button
                type="button"
                className="btn btn-secondary rfc__btn"
                // A dismissed share sheet rejects; that is not an error.
                onClick={() => void navigator.share({ text: message }).catch(() => undefined)}
              >
                Share
              </button>
            )}
          </div>
        </>
      ) : (
        <p className="rfc__muted">Referrals are paused right now. Your rewards below still work.</p>
      )}

      <dl className="rfc__stats">
        <div>
          <dt>Friends who ordered</dt>
          <dd>{summary.friendsJoined}</dd>
        </div>
        <div>
          <dt>Rewards earned</dt>
          <dd>{summary.rewardsEarned}</dd>
        </div>
        <div>
          <dt>Store credit</dt>
          <dd>{money(summary.creditBalance)}</dd>
        </div>
      </dl>
      {summary.pending > 0 && (
        <p className="rfc__muted">
          {summary.pending} {summary.pending === 1 ? "reward is" : "rewards are"} waiting for the store to confirm the order.
        </p>
      )}

      {(summary.vouchers.length > 0 || summary.creditBalance > 0) && (
        <div className="rfc__rewards">
          <h3 className="rfc__sub">Your rewards</h3>
          <ul>
            {summary.creditBalance > 0 && (
              <li>
                <span>
                  <strong>{money(summary.creditBalance)}</strong> store credit
                </span>
                <span className="rfc__muted">Use code {STORE_CREDIT_CODE} at checkout</span>
              </li>
            )}
            {summary.vouchers.map((v) => (
              <li key={v.id}>
                <span>
                  <strong>{money(v.amount)}</strong> voucher · <code>{v.code}</code>
                </span>
                <button type="button" className="rfc__copy" aria-label={`Copy voucher code ${v.code ?? ""}`}
                  onClick={() => void copy(v.id, v.code ?? "", "Voucher code")}>
                  {copyLabel(v.id, "Copy")}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="sr-only" aria-live="polite">{announce}</p>
    </section>
  );
}

/** Signed-out #account: why an account is worth it. Shopping never needs one. */
export function ReferralPitch({ program, currency }: { program: ReferralProgram; currency: string }) {
  return (
    <aside className="rfc-pitch" aria-label="Refer friends and earn">
      <span className="rfc-pitch__badge" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M20 12v10H4V12" /><path d="M2 7h20v5H2z" /><path d="M12 22V7" />
          <path d="M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7z" /><path d="M12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z" />
        </svg>
      </span>
      <div>
        <p className="rfc-pitch__title">
          Refer friends, earn {rewardOfferText(program, currency)}
        </p>
        <p className="rfc__muted">
          Sign in or create a free account to get your own code. Friends get {friendOfferText(program, currency)} their
          first order. You can still shop without an account.
        </p>
      </div>
    </aside>
  );
}
