// The `?ref=CODE` invite link: remembered for the visit so the checkout can
// fill the code in, whichever page the shopper browses first. Per tab
// (sessionStorage) and display only: the server validates the code at Apply
// and again at placement.

import { parseRefParam } from "@/lib/storefront/referrals";

const KEY = "sf_ref";

export function captureReferralParam(): void {
  try {
    const code = parseRefParam(window.location.search);
    if (code) window.sessionStorage.setItem(KEY, code);
  } catch {
    /* storage blocked: the shopper can still type the code */
  }
}

export function readCapturedReferral(): string {
  try {
    return window.sessionStorage.getItem(KEY) ?? "";
  } catch {
    return "";
  }
}
