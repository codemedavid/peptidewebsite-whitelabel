"use client";

// Public rendering of per-product protocol details (FEATURES.STORE_PROTOCOL_DETAILS).
// The fields only reach the client when the tenant is granted — storefront-brand
// strips them otherwise — so these render nothing on every other store.

import type { Protocol } from "../types";
import { imageUrl } from "@/lib/media/image-url";
import { PROTOCOL_THUMB_WIDTH } from "@/lib/storefront/protocol-images";
import "./protocol-details.css";

const clean = (list: string[] | undefined): string[] =>
  (list ?? []).map((s) => s.trim()).filter(Boolean);

type IntroProps = {
  protocol: Protocol;
  onViewPhoto: (src: string, alt: string) => void;
};

/** Product photo, general information and the numbered how-to-use steps. */
export function ProtocolDetailsIntro({ protocol, onViewPhoto }: IntroProps) {
  const photo = (protocol.photo ?? "").trim();
  const overview = (protocol.overview ?? "").trim();
  const steps = clean(protocol.steps);
  if (!photo && !overview && steps.length === 0) return null;
  const alt = `${protocol.name} product photo`;

  return (
    <div className="protocol-details">
      {(photo || overview) && (
        <div className="protocol-details__about">
          {photo && (
            <button
              type="button"
              className="protocol-details__photo"
              onClick={() => onViewPhoto(photo, alt)}
              aria-label={`Enlarge ${alt}`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={imageUrl(photo, { width: PROTOCOL_THUMB_WIDTH })} alt={alt} loading="lazy" width={320} height={320} />
            </button>
          )}
          {overview && (
            <div>
              <div className="eyebrow protocol-details__label">General information</div>
              <p className="protocol-details__text">{overview}</p>
            </div>
          )}
        </div>
      )}
      {steps.length > 0 && (
        <div>
          <div className="eyebrow protocol-details__label">How to use</div>
          <ol className="protocol-details__steps">
            {steps.map((step, j) => (
              <li key={j}>{step}</li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
}

/** Precautions / warnings and storage after reconstitution. */
export function ProtocolDetailsCare({ protocol }: { protocol: Protocol }) {
  const precautions = clean(protocol.precautions);
  const storageAfter = (protocol.storageAfter ?? "").trim();
  if (precautions.length === 0 && !storageAfter) return null;

  return (
    <>
      {precautions.length > 0 && (
        <div className="protocol-details__warn" role="note">
          <div className="eyebrow protocol-details__label">Precautions</div>
          <ul>
            {precautions.map((item, j) => (
              <li key={j}>{item}</li>
            ))}
          </ul>
        </div>
      )}
      {storageAfter && (
        <div className="protocols__storage">
          <strong>After reconstitution:</strong> {storageAfter}
        </div>
      )}
    </>
  );
}
