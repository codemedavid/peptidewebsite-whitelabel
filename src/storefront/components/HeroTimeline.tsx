// The owner-written Timeline in its "hero" placement (store admin → Timeline).
// Hero renders it under its own content; a store that hides the hero still gets
// it in the same spot, on its own (`standalone`), instead of losing it silently.

import type { Brand } from "../types";
import { isTimelineVisible } from "@/lib/storefront/timeline";
import { TimelineCard } from "./TimelineCard";

type HeroTimelineProps = {
  brand: Pick<Brand, "timeline">;
  standalone?: boolean;
};

export function HeroTimeline({ brand, standalone = false }: HeroTimelineProps) {
  if (!brand.timeline || !isTimelineVisible(brand.timeline, "hero")) return null;
  return (
    <div className={`container hero__timeline-below${standalone ? " hero__timeline-below--standalone" : ""}`}>
      <TimelineCard config={brand.timeline} variant="hero" />
    </div>
  );
}
