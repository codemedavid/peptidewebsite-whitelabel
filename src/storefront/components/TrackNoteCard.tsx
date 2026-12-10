"use client";

// Track-Order Delivery Note card — the per-tenant informational card shown on
// the storefront Track Order page, directly under the order-number search box.
// Reused by the live page and by the store-admin editor's live preview, so it is
// a pure presentational component driven entirely by TrackNoteConfig. All copy is
// rendered as React text nodes (HTML-escaped by React) — never innerHTML.
//
// Layout, top to bottom, every part optional:
//   section header  eyebrow · heading · intro            (centered, outside the card)
//   card head       courier badge + title · subtitle
//   schedule        icon + text lines (days, cut-off, pick-up, closed days)
//   footnote        italic fine print
//   rate strip      region → fee / estimate tiles

import type { ReactNode } from "react";

import type { TrackNoteConfig, TrackNoteIcon } from "@/lib/storefront/track-note";

const ICON_PATHS: Record<TrackNoteIcon, ReactNode> = {
  check: <path d="m5 12 5 5L20 7" />,
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </>
  ),
  box: (
    <>
      <path d="M21 8 12 3 3 8v8l9 5 9-5z" />
      <path d="m3 8 9 5 9-5M12 13v8" />
    </>
  ),
  x: <path d="M18 6 6 18M6 6l12 12" />,
  truck: (
    <>
      <path d="M10 17h4V5H2v12h3" />
      <path d="M20 17h2v-3.34a4 4 0 0 0-1.17-2.83L19 9h-5v8h2" />
      <circle cx="7.5" cy="17.5" r="2.5" />
      <circle cx="17.5" cy="17.5" r="2.5" />
    </>
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 16v-4M12 8h.01" />
    </>
  ),
};

function NoteIcon({ name }: { name: TrackNoteIcon }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}
         strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {ICON_PATHS[name]}
    </svg>
  );
}

export function TrackNoteCard({ config }: { config: TrackNoteConfig }) {
  const eyebrow = config.eyebrow ?? "";
  const heading = config.heading ?? "";
  const intro = config.intro ?? "";
  const schedule = config.schedule ?? [];
  const hasHeader = Boolean(eyebrow || heading || intro);
  const hasCardHead = Boolean(config.title || config.subtitle);
  const hasCardBody = hasCardHead || schedule.length > 0 || config.rows.length > 0 || Boolean(config.footnote);
  const label = heading || config.title || "Delivery information";

  return (
    <section className="track-note-wrap" aria-label={label}>
      {hasHeader && (
        <header className="track-note__section-head">
          {eyebrow && <p className="track-note__eyebrow">{eyebrow}</p>}
          {heading && <h2 className="track-note__heading">{heading}</h2>}
          {intro && <p className="track-note__intro">{intro}</p>}
        </header>
      )}

      {hasCardBody && (
        <div className="track-note">
          {hasCardHead && (
            <div className="track-note__head">
              <span className="track-note__icon">
                <NoteIcon name="truck" />
              </span>
              <div className="track-note__head-text">
                {config.title && <span className="track-note__title">{config.title}</span>}
                {config.subtitle && <span className="track-note__sub">{config.subtitle}</span>}
              </div>
            </div>
          )}

          {schedule.length > 0 && (
            <ul className="track-note__schedule">
              {schedule.map((item, i) => (
                <li key={i} className="track-note__line" data-icon={item.icon}>
                  <span className="track-note__line-icon">
                    <NoteIcon name={item.icon} />
                  </span>
                  {item.text}
                </li>
              ))}
            </ul>
          )}

          {config.footnote && <p className="track-note__footnote">{config.footnote}</p>}

          {config.rows.length > 0 && (
            <dl className="track-note__grid">
              {config.rows.map((row, i) => (
                <div key={i} className="track-note__row">
                  <dt className="track-note__region">{row.region}</dt>
                  <dd className="track-note__estimate">{row.estimate}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      )}
    </section>
  );
}
