"use client";

// A small note hanging under the header's account icon while the store's
// referral program is live: "Earn ₱100 for you and a friend". Tapping it
// opens My Account (sign in, then the Invite friends card). The shopper can
// close it; that choice is remembered on this device. It only renders after
// mount (it reads localStorage), so the server HTML never disagrees with it.

import { useEffect, useState } from "react";

import { referralNudgeText, type ReferralProgram } from "@/lib/storefront/referrals";
import "./header-referral-note.css";

const HIDDEN_KEY = "sf_ref_note_hidden";

interface HeaderReferralNoteProps {
  program: ReferralProgram;
  currency: string;
}

function readHidden(): boolean {
  try {
    return window.localStorage.getItem(HIDDEN_KEY) === "1";
  } catch {
    return false; // storage blocked (private mode): just show the note
  }
}

export function HeaderReferralNote({ program, currency }: HeaderReferralNoteProps) {
  const [show, setShow] = useState(false);

  useEffect(() => {
    setShow(!readHidden());
  }, []);

  if (!show) return null;

  const dismiss = () => {
    setShow(false);
    try {
      window.localStorage.setItem(HIDDEN_KEY, "1");
    } catch {
      // Not remembered; it comes back on the next visit. Harmless.
    }
  };

  return (
    <div className="hdr-ref-note" role="note">
      <a href="#account" className="hdr-ref-note__link">
        <svg viewBox="0 0 24 24" width={14} height={14} fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M20 12v9H4v-9M2 7h20v5H2zM12 21V7M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7zM12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z" />
        </svg>
        <span>{referralNudgeText(program, currency)}</span>
      </a>
      <button type="button" className="hdr-ref-note__close" aria-label="Hide this note" onClick={dismiss}>
        <svg viewBox="0 0 24 24" width={12} height={12} fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" aria-hidden>
          <path d="M6 6l12 12M18 6L6 18" />
        </svg>
      </button>
    </div>
  );
}
