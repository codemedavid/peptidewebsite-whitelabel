"use client";

// The raffle prize photos as one big swipeable carousel: native scroll-snap
// (touch swipe, trackpad, keyboard arrows), dots + prev/next, "2 / 5" count.
// `sheet` sits at the top of the raffle sheet (tap a photo → `zoom`);
// `zoom` is the full-screen viewer, opened on the tapped photo.

import { useCallback, useEffect, useRef, useState } from "react";

import { imageUrl } from "@/lib/media/image-url";
import type { RafflePhoto } from "@/lib/storefront/raffle";

type Props = {
  photos: RafflePhoto[];
  variant: "sheet" | "zoom";
  startIndex?: number;
  /** Sheet only: open the full-screen viewer on this photo. */
  onOpen?: (index: number) => void;
};

const SHEET_WIDTH = 720;
const ZOOM_WIDTH = 1600;

export function RafflePhotoCarousel({ photos, variant, startIndex = 0, onOpen }: Props) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(startIndex);
  const count = photos.length;

  // Open on the tapped photo without an animated scroll.
  useEffect(() => {
    const track = trackRef.current;
    if (track && startIndex > 0) track.scrollLeft = startIndex * track.clientWidth;
  }, [startIndex]);

  // The slide that fills most of the track is the current one.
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

  const go = useCallback(
    (index: number) => {
      const track = trackRef.current;
      if (!track) return;
      const next = (index + count) % count;
      track.scrollTo({ left: next * track.clientWidth, behavior: "smooth" });
    },
    [count],
  );

  if (count === 0) return null;
  const width = variant === "zoom" ? ZOOM_WIDTH : SHEET_WIDTH;
  const current = photos[Math.min(active, count - 1)];

  return (
    <div
      className={`sf-raffle-carousel sf-raffle-carousel--${variant}`}
      role="region"
      aria-roledescription="carousel"
      aria-label="Raffle prize photos"
    >
      <div
        ref={trackRef}
        className="sf-raffle-carousel__track"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === "ArrowRight") go(active + 1);
          else if (e.key === "ArrowLeft") go(active - 1);
          else return;
          e.preventDefault();
          e.stopPropagation();
        }}
      >
        {photos.map((photo, i) => (
          <div
            key={`${photo.src}-${i}`}
            data-index={i}
            className="sf-raffle-carousel__slide"
            role="group"
            aria-roledescription="slide"
            aria-label={`${i + 1} of ${count}: ${photo.prizeName}`}
          >
            {variant === "sheet" && onOpen ? (
              <button type="button" className="sf-raffle-carousel__open" onClick={() => onOpen(i)} aria-label={`See ${photo.prizeName} full screen`}>
                <img src={imageUrl(photo.src, { width })} alt="" loading={i === 0 ? "eager" : "lazy"} draggable={false} />
              </button>
            ) : (
              <img src={imageUrl(photo.src, { width })} alt={photo.prizeName} loading={i === 0 ? "eager" : "lazy"} draggable={false} />
            )}
          </div>
        ))}
      </div>

      {count > 1 && (
        <>
          <button type="button" className="sf-raffle-carousel__arrow sf-raffle-carousel__arrow--prev" onClick={() => go(active - 1)} aria-label="Previous photo">
            <Chevron dir="left" />
          </button>
          <button type="button" className="sf-raffle-carousel__arrow sf-raffle-carousel__arrow--next" onClick={() => go(active + 1)} aria-label="Next photo">
            <Chevron dir="right" />
          </button>
        </>
      )}

      <div className="sf-raffle-carousel__foot">
        <span className="sf-raffle-carousel__name">{current.prizeName}</span>
        {count > 1 && (
          <>
            <span className="sf-raffle-carousel__dots" aria-hidden="true">
              {photos.map((photo, i) => (
                <span key={`${photo.src}-${i}`} className={i === active ? "is-on" : ""} />
              ))}
            </span>
            <span className="sf-raffle-carousel__count" aria-live="polite">
              {Math.min(active, count - 1) + 1} / {count}
            </span>
          </>
        )}
      </div>
    </div>
  );
}

function Chevron({ dir }: { dir: "left" | "right" }) {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={dir === "left" ? "M15 5l-7 7 7 7" : "M9 5l7 7-7 7"} />
    </svg>
  );
}
