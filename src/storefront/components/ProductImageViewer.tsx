"use client";

// Full-screen product photo viewer, opened by tapping the photo in the product
// detail popup. The popup crops its photo to a square (a 16:10 strip on
// phones); here the WHOLE image shows, as large as the screen allows. A back
// arrow (and Esc, or a tap on the dark backdrop) returns to the popup.
// Several photos swipe with native scroll-snap, like the card gallery.

import { useCallback, useEffect, useRef, useState } from "react";

import { imageSrcSet, imageUrl } from "@/lib/media/image-url";

import "./product-image-viewer.css";

export type ViewerPhoto = { src: string; label: string };

type Props = {
  photos: readonly ViewerPhoto[];
  startIndex: number;
  productName: string;
  onClose: () => void;
};

const VIEWER_WIDTH = 1600;
const VIEWER_SRCSET = [800, 1200, 1600, 2000];

export function ProductImageViewer({ photos, startIndex, productName, onClose }: Props) {
  const trackRef = useRef<HTMLDivElement>(null);
  const backRef = useRef<HTMLButtonElement>(null);
  const count = photos.length;
  const [active, setActive] = useState(() => Math.min(Math.max(startIndex, 0), Math.max(count - 1, 0)));

  // Open on the tapped photo without an animated scroll, put focus on Back,
  // and hand focus back to whatever opened the viewer when it closes.
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const track = trackRef.current;
    if (track && active > 0) track.scrollLeft = active * track.clientWidth;
    backRef.current?.focus();
    return () => opener?.focus?.();
    // Runs once on open; `active` is only the starting slide here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const go = useCallback(
    (index: number) => {
      const track = trackRef.current;
      if (!track || count < 2) return;
      const next = Math.min(count - 1, Math.max(0, index));
      track.scrollTo({ left: next * track.clientWidth, behavior: "smooth" });
    },
    [count],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowRight") go(active + 1);
      else if (e.key === "ArrowLeft") go(active - 1);
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, go, onClose]);

  // The slide filling most of the track is the current one.
  useEffect(() => {
    const track = trackRef.current;
    if (!track || count < 2) return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) setActive(Number((e.target as HTMLElement).dataset.index));
        }
      },
      { root: track, threshold: 0.6 },
    );
    track.querySelectorAll("[data-index]").forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [count]);

  if (count === 0) return null;

  return (
    <div
      className="sf-pview"
      role="dialog"
      aria-modal="true"
      aria-label={`Photos of ${productName}`}
      onClick={(e) => {
        // The detail popup underneath closes on a backdrop click; keep this
        // click from reaching it, and only close the viewer itself.
        e.stopPropagation();
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="sf-pview__bar">
        <button ref={backRef} type="button" className="sf-pview__back" onClick={onClose} aria-label="Back to product">
          <Chevron dir="left" />
          <span>Back</span>
        </button>
        {count > 1 && (
          <span className="sf-pview__count" aria-live="polite">
            {active + 1} / {count}
          </span>
        )}
      </div>

      <div ref={trackRef} className="sf-pview__track">
        {photos.map((photo, i) => (
          <div
            key={`${photo.src}-${i}`}
            data-index={i}
            className="sf-pview__slide"
            role="group"
            aria-roledescription="slide"
            aria-label={`${i + 1} of ${count}`}
            onClick={(e) => {
              // A tap on the empty space around a photo closes, like the backdrop.
              if (e.target === e.currentTarget) onClose();
            }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={imageUrl(photo.src, { width: VIEWER_WIDTH })}
              srcSet={imageSrcSet(photo.src, VIEWER_SRCSET)}
              sizes="100vw"
              alt={photo.label}
              loading={i === startIndex ? "eager" : "lazy"}
              decoding="async"
              draggable={false}
            />
          </div>
        ))}
      </div>

      {count > 1 && (
        <>
          <button
            type="button"
            className="sf-pview__arrow sf-pview__arrow--prev"
            onClick={() => go(active - 1)}
            disabled={active <= 0}
            aria-label="Previous photo"
          >
            <Chevron dir="left" />
          </button>
          <button
            type="button"
            className="sf-pview__arrow sf-pview__arrow--next"
            onClick={() => go(active + 1)}
            disabled={active >= count - 1}
            aria-label="Next photo"
          >
            <Chevron dir="right" />
          </button>
        </>
      )}
    </div>
  );
}

function Chevron({ dir }: { dir: "left" | "right" }) {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={dir === "left" ? "M15 5l-7 7 7 7" : "M9 5l7 7-7 7"} />
    </svg>
  );
}
