"use client";

// Root of the white-label storefront. Hash-routed single-page app (mirrors the
// design prototype): header + footer persist across the home/sub-pages, while
// #admin renders the password-gated store admin with its own chrome.

import { useCallback, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { StoreProvider, useStore } from "./store";
import type { Brand, Category, Product } from "./types";
import { BRAND } from "./data";
import { Header } from "./components/Header";
import { AnnouncementBanner } from "./components/AnnouncementBanner";
import { NoticeModal } from "./components/NoticeModal";
import { AnnouncementPopup } from "./components/AnnouncementPopup";
import { RafflePrizeBubble } from "./components/RafflePrizeBubble";
import { isNoticeModalVisible } from "@/lib/storefront/notice-modal";
import { StorePaused } from "./components/StorePaused";
import { StoreClosedNotice } from "./components/StoreClosedNotice";
// The fallback every code-split route below renders while its chunk downloads.
// The store's OWN loading screen, not a generic ring: it draws the tenant's mark
// and colors from CSS vars the storefront layout paints on its root, so a hash
// navigation looks like the boot splash it follows.
import { BrandPageLoader } from "./components/BrandPageLoader";
import { isTrialPaused } from "@/lib/trial/trial-state";
import { Hero } from "./components/Hero";
import { HeroTimeline } from "./components/HeroTimeline";
import { Categories } from "./components/Categories";
import { CategorySectionsCatalog } from "./components/category-sections/CategorySectionsCatalog";
import { Catalog } from "./components/Catalog";
import { GroupBuyBanner } from "./components/GroupBuyBanner";
import { scopedCatalog } from "@/lib/storefront/group-buy-banner";
import { buildCategoryTiles, normalizeAssurances } from "@/lib/storefront/boutique-home";
import { isBoutiqueLayout, isEditorialLayout, isIntlLocalLayout, isShowcaseLayout } from "@/lib/storefront/home-layout";
import { DEFAULT_INTL_LOCAL, type IntlLocalConfig } from "@/lib/storefront/intl-local/config";
import { marketCatalog, type Market } from "@/lib/storefront/markets";
import { buildFooterSocials, normalizeSocialHref } from "@/lib/storefront/footer-links";
import { IlNavProvider, type IlNavHandlers } from "./components/intl-local/il-nav";
import { IntlLocalStyle } from "./components/intl-local/il-style";
import type { IlResolvedSocial } from "./components/intl-local/IntlLocalHeader";
import { subscribeNewsletterAction } from "@/actions/intl-local";
import { promiseBarVars } from "@/lib/storefront/showcase-home";
import { Footer } from "./components/Footer";
import { TrustStrip } from "./components/TrustStrip";
import { CartCheckout } from "./components/CartCheckout";
import { SaleCampaignBar } from "./components/SaleCampaignBar";
import { isPageVisible } from "./visibility";
import { parseProductHash } from "@/lib/storefront/product-link";
import { parseProtocolHash } from "@/lib/storefront/protocol-link";
import { parseVideoHash } from "@/lib/storefront/recon-videos";
import { resolveHeroCtaLink, type HeroCtaTarget } from "@/lib/storefront/hero-links";
import { getAccessLabel, isMembersOnlyStore } from "./members-only";
import { isGroupBuyOnlyHome } from "@/lib/storefront/gb-only-home";
import { resolveHeroMedia, resolveHeroMediaLink } from "@/lib/storefront/hero-media";
import {
  hasStorefrontAdminSessionAction,
  signOutStorefrontAdminAction,
} from "@/actions/storefront-admin";
import { redeemAppHandoffAction } from "@/actions/app-handoff";
import { isAdminPageReload, readNavigationType } from "@/lib/auth/admin-refresh-logout";
import { takeAppHandoff } from "./app-embed";
import { TextColorsStyle } from "./components/TextColorsStyle";
import { BrandStyle } from "./components/BrandStyle";
import { uiStyleAttr } from "@/lib/storefront/ui-style";
import { PaidAccessJoinPage, PaidAccessJoinStrip } from "@/modules/paid-access/ui";
import { captureReferralParam } from "./referral-landing";

// The home/catalog view is what (nearly) every visitor sees, so only its
// chrome is bundled eagerly above. The secondary sub-pages and the entire
// password-gated admin tree are code-split: they download on demand the first
// time their hash route is hit, keeping the public first-load JS small.
const TrackOrderPage = dynamic(() => import("./pages/TrackOrderPage").then((m) => m.TrackOrderPage), { ssr: false, loading: BrandPageLoader });
const OrderConfirmedPage = dynamic(() => import("./pages/OrderConfirmedPage").then((m) => m.OrderConfirmedPage), { ssr: false, loading: BrandPageLoader });
const FAQPage = dynamic(() => import("./pages/FAQPage").then((m) => m.FAQPage), { ssr: false, loading: BrandPageLoader });
const COAPage = dynamic(() => import("./pages/COAPage").then((m) => m.COAPage), { ssr: false, loading: BrandPageLoader });
const ProtocolsPage = dynamic(() => import("./pages/ProtocolsPage").then((m) => m.ProtocolsPage), { ssr: false, loading: BrandPageLoader });
const ReconVideosPage = dynamic(() => import("./pages/ReconVideosPage").then((m) => m.ReconVideosPage), { ssr: false, loading: BrandPageLoader });
const ReconstitutionPage = dynamic(() => import("./pages/ReconstitutionPage").then((m) => m.ReconstitutionPage), { ssr: false, loading: BrandPageLoader });
const ReviewsPage = dynamic(() => import("./pages/ReviewsPage").then((m) => m.ReviewsPage), { ssr: false, loading: BrandPageLoader });
const MerchantPage = dynamic(() => import("./pages/MerchantPage").then((m) => m.MerchantPage), { ssr: false, loading: BrandPageLoader });
const MyGroupBuyOrderPage = dynamic(() => import("./pages/MyGroupBuyOrderPage").then((m) => m.MyGroupBuyOrderPage), { ssr: false, loading: BrandPageLoader });
const AccountPage = dynamic(() => import("./pages/AccountPage").then((m) => m.AccountPage), { ssr: false, loading: BrandPageLoader });
const ArticlesPage = dynamic(() => import("./pages/ArticlesPage").then((m) => m.ArticlesPage), { ssr: false, loading: BrandPageLoader });
const AssessmentPage = dynamic(() => import("./pages/AssessmentPage").then((m) => m.AssessmentPage), { ssr: false, loading: BrandPageLoader });
const GroupBuyPage = dynamic(() => import("./pages/GroupBuyPage").then((m) => m.GroupBuyPage), { ssr: false, loading: BrandPageLoader });
// Opt-in "two ways to order" home (brand.homeLayout === "two-ways"). Code-split so
// the classic-home tenants never download it.
const TwoWaysHome = dynamic(() => import("./components/TwoWaysHome").then((m) => m.TwoWaysHome), { ssr: false, loading: BrandPageLoader });
// Opt-in imagery-led "boutique" home (brand.homeLayout === "boutique"). Same
// treatment: code-split so the classic-home tenants never download it.
const BoutiqueHome = dynamic(() => import("./components/BoutiqueHome").then((m) => m.BoutiqueHome), { ssr: false, loading: BrandPageLoader });
// Opt-in left-rail "editorial" home (brand.homeLayout === "editorial"). Same
// treatment again — classic tenants never download it.
const EditorialHome = dynamic(() => import("./components/EditorialHome").then((m) => m.EditorialHome), { ssr: false, loading: BrandPageLoader });
// Opt-in merchandised "showcase" home (brand.homeLayout === "showcase"). Same
// treatment — classic tenants never download it.
const ShowcaseHome = dynamic(() => import("./components/ShowcaseHome").then((m) => m.ShowcaseHome), { ssr: false, loading: BrandPageLoader });
// The showcase promise bar is chrome above the header on every route, so like
// the editorial rail it renders with no loading fallback.
const ShowcasePromiseBar = dynamic(() => import("./components/ShowcasePromiseBar").then((m) => m.ShowcasePromiseBar), { ssr: false });
// The rail is this layout's CHROME: it persists across every route, so unlike
// the home above it is not code-split — a spinner where the nav should be is
// worse than the few KB it costs the tenants who chose it.
const EditorialRail = dynamic(() => import("./components/EditorialRail").then((m) => m.EditorialRail), { ssr: false });
// Opt-in, fully owner-editable "Intl & Local" home (brand.homeLayout ===
// "intl-local"). Its header, footer and contact button are CHROME on every
// route, so like the editorial rail they load with no fallback.
const IntlLocalHome = dynamic(() => import("./components/intl-local/IntlLocalHome").then((m) => m.IntlLocalHome), { ssr: false, loading: BrandPageLoader });
const IntlLocalHeader = dynamic(() => import("./components/intl-local/IntlLocalHeader").then((m) => m.IntlLocalHeader), { ssr: false });
const IntlLocalFooter = dynamic(() => import("./components/intl-local/IntlLocalFooter").then((m) => m.IntlLocalFooter), { ssr: false });
const IntlLocalFab = dynamic(() => import("./components/intl-local/IntlLocalFooter").then((m) => m.IntlLocalFab), { ssr: false });
const AdminLogin = dynamic(() => import("./admin/AdminLogin").then((m) => m.AdminLogin), { ssr: false, loading: BrandPageLoader });
const AdminPage = dynamic(() => import("./admin/AdminPage").then((m) => m.AdminPage), { ssr: false, loading: BrandPageLoader });

const ROUTES = ["track", "faq", "coa", "protocols", "videos", "calculator", "reviews", "merchant", "groupbuy", "catalog", "admin", "order-confirmed", "account", "articles", "assessment", "my-groupbuy", "shop-local", "shop-international"];

function pageFromHash(): string {
  if (typeof window === "undefined") return "home";
  const h = (window.location.hash || "").replace(/^#/, "");
  // A product deep link (#p/<slug>) is not its own page — it is the home/catalog
  // view with one product's quick-view open. Resolving it to "home" keeps it out
  // of the flat exact-match list above, so it can never shadow a real route.
  if (parseProductHash(h)) return "home";
  // One article (#articles/<slug>) is the Articles page showing that post; the
  // page reads the slug from the hash itself.
  if (h.startsWith("articles/")) return "articles";
  // One protocol (#protocols/<key>) is the Protocols page with that protocol
  // opened — see lib/storefront/protocol-link.ts.
  if (parseProtocolHash(h)) return "protocols";
  // One video (#videos/<key>) is the Videos page scrolled to that video.
  if (parseVideoHash(h)) return "videos";
  return ROUTES.includes(h) ? h : "home";
}

/** The protocol link key in the current hash, or null. */
function protocolKeyFromHash(): string | null {
  if (typeof window === "undefined") return null;
  return parseProtocolHash(window.location.hash);
}

/** The reconstitution-video link key in the current hash, or null. */
function videoKeyFromHash(): string | null {
  if (typeof window === "undefined") return null;
  return parseVideoHash(window.location.hash);
}

/** The product link key in the current hash, or null. */
function productKeyFromHash(): string | null {
  if (typeof window === "undefined") return null;
  return parseProductHash(window.location.hash);
}

function Shell({
  initialProductKey,
  initialProtocolKey,
  initialVideoKey,
}: {
  initialProductKey?: string | null;
  initialProtocolKey?: string | null;
  initialVideoKey?: string | null;
}) {
  const { brand, products, categories, cart, addToCart, cartCounts, setCartMarket, raffleSlots, setRaffleSlots } = useStore();
  const [category, setCategory] = useState("all");
  // "Explore GB #N" scope toggle — default OFF so the normal view is the full
  // catalog; opting in narrows it to the live round's products (presentation only).
  const [gbScope, setGbScope] = useState(false);
  // Catalog search term. Owned here (rather than inside <Catalog>) only for the
  // boutique layout, whose header bar searches the same grid; every other layout
  // leaves <Catalog> uncontrolled and this stays an unused "".
  const [query, setQuery] = useState("");
  // A /protocols/<key> share link arrives with no hash, so the server route's
  // key is what says "this is the Protocols page", from the first render.
  const [page, setPage] = useState(initialProtocolKey ? "protocols" : initialVideoKey ? "videos" : "home");
  // "checking" while the server session is being verified, so entering #admin
  // from inside the SPA doesn't flash the login form at an already-signed-in
  // owner. There is no cached client-side hint to short-circuit this — see
  // verifyAdmin below.
  const [adminAuth, setAdminAuth] = useState<"checking" | "in" | "out">("out");
  const [cartOpen, setCartOpen] = useState(false);
  // The Notice Modal was closed this page load — releases the announcement pop-up.
  const [noticeClosed, setNoticeClosed] = useState(false);
  // Drives the top progress bar — fires immediately on any hash navigation so
  // users get instant visual feedback even before the JS chunk loads.
  const [navKey, setNavKey] = useState(0);
  // Which product's quick-view a shared link asked for. Seeded from the server
  // route (/p/<slug>) so the modal is open on the FIRST paint of a pasted link
  // — waiting for the mount effect below would flash the bare catalog first.
  const [productKey, setProductKey] = useState<string | null>(initialProductKey ?? null);
  // Which protocol a shared link asked for — same seeding, same reasoning.
  const [protocolKey, setProtocolKey] = useState<string | null>(initialProtocolKey ?? null);
  // Which reconstitution video a /videos/<key> link asked for — same seeding.
  const [videoKey, setVideoKey] = useState<string | null>(initialVideoKey ?? null);

  // A toggled-off sub-page should behave as if it isn't there: treat its hash
  // as "home" so direct visits land on the storefront instead of a blank shell.
  const visiblePage = page === "admin" || isPageVisible(brand, page) ? page : "home";
  // Dual-currency (Intl & Local) stores have one shop page per market. On any
  // other store those routes collapse to the ordinary shop / home, so a shared
  // link can never land on an empty page.
  const dual = brand.dualMarket === true && isIntlLocalLayout(brand.homeLayout);
  const activePage =
    !dual && visiblePage === "shop-local" ? "catalog" : !dual && visiblePage === "shop-international" ? "home" : visiblePage;
  // Which market's shop is on screen. The plain catalog route (search, a
  // category link) is the Local shop on a dual store.
  const shopMarket: Market | null = !dual
    ? null
    : activePage === "shop-international"
      ? "international"
      : activePage === "shop-local" || activePage === "catalog"
        ? "local"
        : null;
  // Both carts' units on a dual store; the one cart everywhere else.
  const cartUnits = dual ? cartCounts.local + cartCounts.international : cart.length;
  const openCart = () => {
    // Open the cart of the shop the shopper is in; elsewhere keep the last one.
    if (shopMarket) setCartMarket(shopMarket);
    setCartOpen(true);
  };

  // Exactly what the catalog grid renders — the boutique tiles are built from
  // this same list so a tile's count can never disagree with the shelf it opens.
  const visibleProducts = scopedCatalog(
    products.filter((p) => p.available !== false),
    brand.groupBuyBanner ?? null,
    gbScope,
  );

  // Resolve initial route + auth after mount (avoids SSR hash mismatch).
  useEffect(() => {
    // An invite link (?ref=CODE) pre-fills the checkout's discount code.
    if (brand.referralsLive) captureReferralParam();
    // No hash means "whatever the server route said": "/" and /p/<slug> are
    // already "home", and /protocols/<key> must not be reset to it.
    setPage((prev) => (window.location.hash ? pageFromHash() : prev));
    // A #p/<slug> hash present at mount (someone pasted the SPA form of the
    // link) resolves the same way the server route's initialProductKey does.
    setProductKey((prev) => productKeyFromHash() ?? prev);
    setProtocolKey((prev) => protocolKeyFromHash() ?? prev);
    setVideoKey((prev) => videoKeyFromHash() ?? prev);

    // The admin gate is a REAL server session — always ask the server, never a
    // cached client-side hint. Refreshing the admin page ends that session (see
    // below), so a sessionStorage flag — which survives a refresh — would be
    // wrong on exactly the case it existed for.
    const verifyAdmin = () => {
      setAdminAuth("checking");
      // Inside the Pepweb app, a one-time handoff token signs this WebView in
      // first (app-embed.ts); a failed redeem just falls through to the login.
      const handoff = takeAppHandoff();
      void (handoff ? redeemAppHandoffAction(handoff).catch(() => null) : Promise.resolve(null))
        .then(() => hasStorefrontAdminSessionAction())
        .then((ok) => setAdminAuth(ok ? "in" : "out"))
        .catch(() => setAdminAuth("out"));
    };
    if (pageFromHash() === "admin") {
      // A refresh OF THE ADMIN PAGE signs the owner out (and only that — opening
      // the shop in another tab no longer does; lib/auth/admin-refresh-logout.ts).
      if (isAdminPageReload(readNavigationType(window.performance), window.location.hash)) {
        setAdminAuth("out");
        void signOutStorefrontAdminAction().catch(() => {});
      } else {
        verifyAdmin();
      }
    }

    const onHash = () => {
      const next = pageFromHash();
      setNavKey((k) => k + 1); // triggers a fresh progress bar animation
      setPage(next);
      // Follow the hash in BOTH directions: a new product link opens that
      // product, and navigating away (Back out of #p/<slug>) clears it so the
      // modal doesn't reopen itself on the next render.
      setProductKey(productKeyFromHash());
      setProtocolKey(protocolKeyFromHash());
      setVideoKey(videoKeyFromHash());
      if (next === "admin") verifyAdmin();
      if (next !== "catalog") window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  // If the active category is removed by the owner (live, or between loads),
  // fall back to "All Products" so the catalog never dead-ends on a now-gone
  // filter id with no chip highlighted.
  useEffect(() => {
    if (category !== "all" && !categories.some((c) => c.id === category)) {
      setCategory("all");
    }
  }, [categories, category]);

  const goHome = () => {
    window.location.hash = "";
    setPage("home");
  };
  const logoutAdmin = () => {
    // Drop the UI immediately, then kill the server cookie. Without the action
    // call an explicit "Log out" only cleared client state and left a valid
    // sf_admin_session behind for anyone returning to #admin.
    setAdminAuth("out");
    void signOutStorefrontAdminAction().catch(() => {});
    goHome();
  };
  // The session ended under the dashboard (expired, staff removed). Show the
  // sign-in right here on #admin. This used to be logoutAdmin, which also sent
  // the owner to the shop with no visible way back. Stable identity: AdminPage
  // re-checks the session whenever this changes.
  const adminSessionLost = useCallback(() => setAdminAuth("out"), []);
  // "View website" opens the shop in its own tab and leaves the dashboard
  // where it was — the owner's way back is just the tab they came from.
  const viewSiteFromAdmin = () => {
    window.open("/", "_blank", "noopener");
  };
  const boutique = isBoutiqueLayout(brand.homeLayout);
  const editorial = isEditorialLayout(brand.homeLayout);
  const showcase = isShowcaseLayout(brand.homeLayout);
  const intlLocal = isIntlLocalLayout(brand.homeLayout);
  const ilConfig: IntlLocalConfig = brand.intlLocal ?? DEFAULT_INTL_LOCAL;
  // Every owner-selectable layout keeps the full grid off the home, so "go to
  // the catalog" is a ROUTE on each of them rather than a scroll down the home.
  const catalogIsOwnScreen = boutique || editorial || showcase || intlLocal;
  // Group-buy-only store (on-hand hidden): the home IS the group buy, so the
  // separate #groupbuy page and the catalog would list the same round twice.
  const gbOnlyHome = isGroupBuyOnlyHome(brand);
  const showGbHome =
    gbOnlyHome && (activePage === "home" || activePage === "catalog" || activePage === "groupbuy");
  const scrollToCatalog = () => {
    document.querySelector("#catalog")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  // Navigate a banner slide's page link through the same hash router the hero
  // CTAs use (catalog scrolls on home; home clears the hash; else set the route).
  const goToRoute = (route: string) => {
    if (route === "home") return goHome();
    // Every "group buy" door on that store leads to the home's own listing.
    if (route === "catalog" || (gbOnlyHome && route === "groupbuy")) {
      // On the boutique layout the catalog is its own SCREEN, not a section of
      // the home — the home stops at category discovery. Every other layout
      // keeps the historical behaviour: go home and scroll to the grid.
      if (catalogIsOwnScreen) {
        window.location.hash = "catalog";
        return;
      }
      if (page !== "home") goHome();
      setTimeout(scrollToCatalog, 50);
      return;
    }
    window.location.hash = route;
  };

  // Resolve a hero CTA (primary = 1, secondary = 2) into its click handler from
  // the owner-configured link target. Custom URLs open in a new tab; page links
  // route through the hash router (the catalog link scrolls to the catalog on
  // home). Defaults mirror the store-admin editor: primary → catalog, secondary
  // → reviews, so legacy tenants keep a sensible primary "shop" action.
  // Turn a resolved link target into the click handler that performs it. Shared
  // by the hero CTA buttons and the image-hero banner so both obey identical
  // navigation rules.
  const targetHandler = (target: HeroCtaTarget): (() => void) => {
    switch (target.kind) {
      case "external":
        return () => window.open(target.url, "_blank", "noopener,noreferrer");
      case "catalog":
        // Same rule as goToRoute: where the catalog is its own screen there is
        // no #catalog section on the home to scroll to, so a hero "Shop now"
        // pointed at the catalog would do nothing at all.
        return () => goToRoute("catalog");
      case "home":
        return goHome;
      case "route":
        return () => {
          window.location.hash = target.route;
        };
      case "none":
      default:
        return () => {};
    }
  };

  const heroCtaTarget = (n: 1 | 2): HeroCtaTarget =>
    resolveHeroCtaLink(
      n === 1
        ? { type: brand.heroCta1LinkType, page: brand.heroCta1LinkPage, url: brand.heroCta1LinkUrl }
        : { type: brand.heroCta2LinkType, page: brand.heroCta2LinkPage, url: brand.heroCta2LinkUrl },
      n,
    );

  // Locked out of a paid group buy with nothing else on the shelf (a
  // group-buy-only store): every "shop" door would open an empty catalog, so
  // the header button and a catalog-bound hero button become Get access.
  const membersOnly = isMembersOnlyStore(brand, visibleProducts.length);
  // Category sections (operator grant, default OFF): the classic home lists
  // every category as its own section under a sticky scroll-following bar,
  // instead of filter chips. A members-only shelf keeps the classic catalog,
  // which owns the locked-round panel.
  const categorySections = brand.categorySectionsEntitled === true && !membersOnly;
  const accessCta = getAccessLabel(brand.groupBuyTeaser ?? {});
  const heroGoesToCatalog = heroCtaTarget(1).kind === "catalog";
  const heroCtaHandler = (n: 1 | 2): (() => void) =>
    n === 1 && membersOnly && heroGoesToCatalog ? () => goToRoute("groupbuy") : targetHandler(heroCtaTarget(n));
  const heroBrand: Brand = membersOnly && heroGoesToCatalog ? { ...brand, heroCta1: accessCta } : brand;

  // Whole-banner click in image mode. An owner who picked "not clickable" (or a
  // custom link whose URL was stripped) resolves to `none` — we pass undefined
  // so <Hero> renders a plain, non-interactive banner rather than a dead link.
  const heroMediaHandler = ((): (() => void) | undefined => {
    const media = resolveHeroMedia(brand);
    if (media.mode !== "image") return undefined;
    const target = resolveHeroMediaLink(media);
    return target.kind === "none" ? undefined : targetHandler(target);
  })();

  // Intl & Local wiring: one navigator for every menu item, card, button and
  // footer link, and the social list the top bar and footer share.
  const ilHandlers: IlNavHandlers = {
    onRoute: goToRoute,
    onHome: goHome,
    onCatalog: (id) => {
      setCategory(id || "all");
      goToRoute("catalog");
    },
    onHomeScreen: activePage === "home",
  };
  const ilSocials: IlResolvedSocial[] = !intlLocal
    ? []
    : ilConfig.footer.useStoreSocials
      ? buildFooterSocials({ ...brand, footerShowSocials: true }).map((s, i) => ({
          id: `store-${i}`,
          icon: s.icon,
          href: s.href,
          label: s.label || s.icon,
        }))
      : ilConfig.footer.socials.flatMap((s) => {
          const href = normalizeSocialHref(s.url);
          return href ? [{ id: s.id, icon: s.platform, href, label: s.platform }] : [];
        });

  // Admin — password-gated, no site chrome (branding editor still available).
  if (activePage === "admin") {
    return (
      <>
        {navKey > 0 && <div key={navKey} className="sf-nav-progress" />}
        {adminAuth === "checking" ? (
          <BrandPageLoader />
        ) : adminAuth === "in" ? (
          <AdminPage
            brand={brand}
            onLogout={logoutAdmin}
            onSessionLost={adminSessionLost}
            onExitToSite={viewSiteFromAdmin}
          />
        ) : (
          <AdminLogin brand={brand} onSuccess={() => setAdminAuth("in")} />
        )}
      </>
    );
  }

  // Trial expiry (trial system): a paused store's ENTIRE public surface is the
  // branded pause card — nav, catalog and checkout all disappear. Server-
  // authoritative twin: placeStorefrontOrderAction re-checks the same rule.
  // #admin (above) stays reachable so the owner can upgrade or downgrade.
  if (isTrialPaused(brand.trial)) {
    return <StorePaused brand={brand} />;
  }

  return (
    <MaybeIlNav on={intlLocal} brand={brand} categories={categories} config={ilConfig} handlers={ilHandlers}>
      <TextColorsStyle textColors={brand.textColors} />
      {navKey > 0 && <div key={navKey} className="sf-nav-progress" />}
      {brand.showHeader !== false && editorial && (
        <EditorialRail
          brand={brand}
          cartCount={cart.length}
          onCartClick={() => setCartOpen(true)}
          onHome={goHome}
          query={query}
          onQuery={(q) => {
            setQuery(q);
            if (activePage !== "catalog") goToRoute("catalog");
          }}
        />
      )}

      {showcase && (
        <ShowcasePromiseBar
          assurances={normalizeAssurances(brand.boutique?.assurances)}
          colorVars={promiseBarVars(brand)}
        />
      )}

      {brand.showHeader !== false && intlLocal && (
        <IntlLocalHeader
          config={ilConfig}
          storeName={brand.name}
          storeLogoUrl={brand.logoUrl}
          logoCurve={brand.logoCurve}
          socials={ilSocials}
          cartCount={cartUnits}
          onCart={openCart}
          onHome={goHome}
          onSearch={(q) => {
            setQuery(q);
            // Search the shop the shopper is in (International stays International).
            if (shopMarket === "international") window.location.hash = "shop-international";
            else goToRoute("catalog");
          }}
        />
      )}

      {brand.showHeader !== false && !editorial && !intlLocal && (
        <Header
          brand={membersOnly ? { ...brand, ctaLabel: accessCta } : brand}
          cartCount={cart.length}
          onCartClick={() => setCartOpen(true)}
          onShopClick={() => goToRoute(membersOnly ? "groupbuy" : "catalog")}
          discovery={
            boutique
              ? {
                  tiles: buildCategoryTiles(visibleProducts, categories, brand.defaultProductImage),
                  query,
                  // Searching or picking a category takes the shopper to the
                  // grid — on this layout that is the catalog SCREEN.
                  onQuery: (q) => {
                    setQuery(q);
                    if (activePage !== "catalog") goToRoute("catalog");
                  },
                  onCategory: (id) => {
                    setCategory(id);
                    goToRoute("catalog");
                  },
                }
              : undefined
          }
        />
      )}

      <AnnouncementBanner brand={brand} onRoute={goToRoute} />

      {/* Sale Campaign countdown (teaser → live). Renders nothing unless the
          operator granted it and the owner's campaign is in its teaser or live
          window — the phase is decided against the browser clock. */}
      <SaleCampaignBar brand={brand} />

      {/* Owner's shop switch. Sits inside the shared chrome so a shopper who
          deep-links to #groupbuy or #catalog is told the shop is shut too — not
          only whoever lands on the home page. Renders nothing when open. */}
      <StoreClosedNotice brand={brand} />

      {/* Per-tenant notice/disclaimer — pops on every visit when the operator has
          granted it AND the owner enabled it (gate lives in the modal). */}
      <NoticeModal brand={brand} onDismiss={() => setNoticeClosed(true)} />

      {/* Owner's announcement / new-drop / promo pop-up. Waits for the notice
          above so two dialogs never stack. */}
      <AnnouncementPopup
        brand={brand}
        products={products}
        blocked={isNoticeModalVisible(brand.noticeModal) && !noticeClosed}
        onRoute={goToRoute}
      />

      {/* Raffle promo: the round prize bubble + raffle sheet. Its own clock
          decides whether the raffle is live. "Buy a slot" puts at least one
          slot in the local cart and opens it. */}
      <RafflePrizeBubble
        raffle={brand.raffle}
        currency={brand.currency || "₱"}
        accountsEnabled={brand.customerAccountsEnabled === true}
        hasProducts={cartCounts.local > 0}
        hidden={activePage === "admin" || activePage === "order-confirmed"}
        onBuySlot={() => {
          setRaffleSlots(Math.max(1, raffleSlots));
          setCartMarket("local");
          setCartOpen(true);
        }}
      />

      {activePage === "track" && <TrackOrderPage brand={brand} onBack={goHome} />}
      {activePage === "order-confirmed" && <OrderConfirmedPage brand={brand} onBack={goHome} />}
      {activePage === "faq" && <FAQPage brand={brand} onBack={goHome} />}
      {activePage === "coa" && <COAPage brand={brand} onBack={goHome} />}
      {activePage === "protocols" && (
        <ProtocolsPage brand={brand} onBack={goHome} openKey={protocolKey} />
      )}
      {activePage === "videos" && <ReconVideosPage brand={brand} onBack={goHome} openKey={videoKey} />}
      {activePage === "calculator" && <ReconstitutionPage brand={brand} onBack={goHome} />}
      {activePage === "reviews" && <ReviewsPage brand={brand} onBack={goHome} />}
      {activePage === "merchant" && <MerchantPage brand={brand} onBack={goHome} />}
      {activePage === "account" && <AccountPage brand={brand} onBack={goHome} />}
      {activePage === "my-groupbuy" && <MyGroupBuyOrderPage brand={brand} onBack={goHome} />}
      {activePage === "articles" && <ArticlesPage brand={brand} onBack={goHome} />}
      {activePage === "assessment" && (
        <AssessmentPage brand={brand} onBack={goHome} onCheckout={() => setCartOpen(true)} />
      )}
      {/* A store that HID the group-buy way doesn't serve the page, even by
          direct #groupbuy link — the way state, not the banner, is the gate
          (the banner has to stay so the round's pre-orders keep off the
          ships-now shelf). */}
      {/* Paid group-buy access: a shopper locked out of the round gets the
          join flow instead (the server already left the round's products and
          prices out of this page — brand.groupBuyTeaser is all there is). */}
      {activePage === "groupbuy" && brand.twoWaysMode?.groupBuy !== "hidden" && brand.groupBuyTeaser && (
        <PaidAccessJoinPage brand={brand} teaser={brand.groupBuyTeaser} onBack={goHome} onSignIn={() => goToRoute("account")} />
      )}
      {activePage === "groupbuy" && !gbOnlyHome && brand.twoWaysMode?.groupBuy !== "hidden" && !brand.groupBuyTeaser && (
        <GroupBuyPage brand={brand} onBack={goHome} onCheckout={() => setCartOpen(true)} />
      )}

      {showGbHome && (
        <>
          {brand.showHero !== false && (
            <Hero
              brand={heroBrand}
              onPrimary={heroCtaHandler(1)}
              onSecondary={heroCtaHandler(2)}
              onMedia={heroMediaHandler}
            />
          )}
          <GroupBuyPage
            brand={brand}
            onBack={goHome}
            onCheckout={() => setCartOpen(true)}
            embedded
            focusProductSlug={productKey}
          />
          <TrustStrip brand={brand} />
        </>
      )}

      {(activePage === "home" || activePage === "catalog") && brand.groupBuyTeaser && brand.twoWaysMode?.groupBuy !== "hidden" && (
        <PaidAccessJoinStrip teaser={brand.groupBuyTeaser} onOpen={() => goToRoute("groupbuy")} />
      )}

      {/* Opt-in "two ways to order" home — a single scroll (hero + on-hand list +
          live group-buy card), driven by the same brand vars. Replaces the classic
          hero → categories → catalog composition below for tenants that enable it. */}
      {/* Opt-in imagery-led "boutique" home — hero banner → shop-by-category tiles
          → catalog → the owner's assurance strip → contact. Owner-selectable, no
          operator grant: it only re-composes config the tenant already has. */}
      {(activePage === "home" || activePage === "catalog") && boutique && (
        <BoutiqueHome
          view={activePage === "catalog" ? "catalog" : "home"}
          onShopAll={() => goToRoute("catalog")}
          brand={heroBrand}
          products={visibleProducts}
          category={category}
          query={query}
          onQueryChange={setQuery}
          onCategoryChange={setCategory}
          onAddToCart={addToCart}
          openProductSlug={productKey}
          onHeroPrimary={heroCtaHandler(1)}
          onHeroSecondary={heroCtaHandler(2)}
          onHeroMedia={heroMediaHandler}
          gbScope={gbScope}
          onGbScope={setGbScope}
        />
      )}

      {(activePage === "home" || activePage === "catalog") && editorial && (
        <EditorialHome
          view={activePage === "catalog" ? "catalog" : "home"}
          onShopAll={() => goToRoute("catalog")}
          brand={heroBrand}
          products={visibleProducts}
          category={category}
          query={query}
          onQueryChange={setQuery}
          onCategoryChange={setCategory}
          onAddToCart={addToCart}
          openProductSlug={productKey}
          onHeroPrimary={heroCtaHandler(1)}
          onHeroSecondary={heroCtaHandler(2)}
          onHeroMedia={heroMediaHandler}
          gbScope={gbScope}
          onGbScope={setGbScope}
        />
      )}

      {(activePage === "home" || activePage === "catalog") && showcase && (
        <ShowcaseHome
          view={activePage === "catalog" ? "catalog" : "home"}
          onShopAll={() => goToRoute("catalog")}
          onRoute={goToRoute}
          brand={heroBrand}
          products={visibleProducts}
          category={category}
          query={query}
          onQueryChange={setQuery}
          onCategoryChange={setCategory}
          onAddToCart={addToCart}
          openProductSlug={productKey}
          onHeroPrimary={heroCtaHandler(1)}
          onHeroSecondary={heroCtaHandler(2)}
          onHeroMedia={heroMediaHandler}
          gbScope={gbScope}
          onGbScope={setGbScope}
        />
      )}

      {(activePage === "home" || activePage === "catalog" || shopMarket !== null) && intlLocal && (
        <IntlLocalHome
          // A shared product link opens its quick view, which lives on the
          // shop screen — so a product link lands there, not on the home.
          view={activePage === "home" && !productKey ? "home" : "catalog"}
          brand={brand}
          config={ilConfig}
          market={shopMarket}
          // Each market lists only what it sells, at its own prices
          // (lib/storefront/markets — the USD view for International).
          products={shopMarket ? marketCatalog(visibleProducts, shopMarket) : visibleProducts}
          category={category}
          query={query}
          onQueryChange={setQuery}
          onCategoryChange={setCategory}
          onAddToCart={addToCart}
          openProductSlug={productKey}
          gbScope={gbScope}
          onGbScope={setGbScope}
          onSubscribe={subscribeNewsletterAction}
        />
      )}

      {(activePage === "home" || activePage === "catalog") && !catalogIsOwnScreen && !gbOnlyHome && brand.homeLayout === "two-ways" && (
        <TwoWaysHome
          brand={brand}
          onCheckout={() => setCartOpen(true)}
          onOpenGroupBuy={() => goToRoute("groupbuy")}
          hero={
            brand.twoWaysHero === "store"
              ? brand.showHero !== false && (
                  <Hero
                    brand={heroBrand}
                    onPrimary={heroCtaHandler(1)}
                    onSecondary={heroCtaHandler(2)}
                    onMedia={heroMediaHandler}
                  />
                )
              : undefined
          }
        />
      )}

      {(activePage === "home" || activePage === "catalog") && !catalogIsOwnScreen && !gbOnlyHome && brand.homeLayout !== "two-ways" && (
        <>
          {brand.showHero !== false ? (
            <Hero
              brand={heroBrand}
              onPrimary={heroCtaHandler(1)}
              onSecondary={heroCtaHandler(2)}
              onMedia={heroMediaHandler}
            />
          ) : (
            // Hero hidden: keep the timeline the owner placed on the home page.
            <HeroTimeline brand={brand} standalone />
          )}
          {/* Nothing to filter on a members-only shelf. */}
          {brand.showCategories !== false && !membersOnly && !categorySections && (
            <Categories categories={categories} active={category} onChange={setCategory} />
          )}
          {brand.groupBuyBanner && (
            <GroupBuyBanner
              banner={brand.groupBuyBanner}
              scopeOn={gbScope}
              onToggle={setGbScope}
            />
          )}
          {brand.showCatalog !== false && categorySections && (
            <CategorySectionsCatalog
              products={visibleProducts}
              categories={categories}
              brand={brand}
              onAddToCart={addToCart}
              openProductSlug={productKey}
              showNav={brand.showCategories !== false}
            />
          )}
          {brand.showCatalog !== false && !categorySections && (
            <Catalog
              // Public catalog hides products the owner marked unavailable; the
              // store admin (separate route below) still sees the full set. The
              // "Explore GB #N" toggle further narrows the view to the live
              // round's products — presentation only; the on-hand gate (in the
              // card + server) still owns what's actually buyable.
              products={visibleProducts}
              category={category}
              onAddToCart={addToCart}
              brand={brand}
              openProductSlug={productKey}
            />
          )}
          {/* Opt-in (Brand.showTrustStrip); renders nothing otherwise. */}
          <TrustStrip brand={brand} />
        </>
      )}

      {brand.showFooter !== false && !intlLocal && <Footer brand={brand} />}
      {brand.showFooter !== false && intlLocal && (
        <IntlLocalFooter footer={ilConfig.footer} storeName={brand.name} socials={ilSocials} />
      )}
      {intlLocal && (
        <IntlLocalFab
          fab={ilConfig.fab}
          isHidden={cartOpen}
          isRaised={cartUnits > 0 && brand.headerShowCart !== false}
        />
      )}

      {cartUnits > 0 && brand.headerShowCart !== false && (
        <button className="cart-fab" aria-label={`Cart (${cartUnits})`} onClick={openCart}>
          <svg viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" width={22} height={22}>
            <circle cx="9" cy="21" r="1" />
            <circle cx="20" cy="21" r="1" />
            <path d="M1 1h4l2.7 13.4a2 2 0 0 0 2 1.6h9.7a2 2 0 0 0 2-1.6L23 6H6" />
          </svg>
          <span className="count">{cartUnits}</span>
        </button>
      )}

      <CartCheckout open={cartOpen} onClose={() => setCartOpen(false)} />
    </MaybeIlNav>
  );
}

/** Keeps `.sf-root[data-sf-ui]` in step with the LIVE brand. The root's
 *  attribute is server-rendered from the brand prop (no flash on load), but
 *  it sits outside StoreProvider, so an owner switching the UI style in the
 *  Tweaks panel would otherwise see no change until a reload. */
function UiStyleSync({ rootRef }: { rootRef: React.RefObject<HTMLDivElement | null> }) {
  const { brand } = useStore();
  const attr = uiStyleAttr(brand.uiStyle);
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    if (attr) root.setAttribute("data-sf-ui", attr);
    else root.removeAttribute("data-sf-ui");
  }, [attr, rootRef]);
  return null;
}

/** The Intl & Local navigator + theme around the storefront tree — and a
 *  plain pass-through for every other layout. */
function MaybeIlNav({
  on,
  brand,
  categories,
  config,
  handlers,
  children,
}: {
  on: boolean;
  brand: Brand;
  categories: Category[];
  config: IntlLocalConfig;
  handlers: IlNavHandlers;
  children: React.ReactNode;
}) {
  if (!on) return <>{children}</>;
  return (
    <IlNavProvider brand={brand} categories={categories} infoPages={config.infoPages} handlers={handlers}>
      <IntlLocalStyle theme={config.theme} scope='.sf-root[data-sf-home="intl-local"]' />
      {children}
    </IlNavProvider>
  );
}

export function StorefrontApp({
  brand = BRAND,
  products,
  tenantKey,
  initialProduct,
  initialProtocol,
  initialVideo,
  children,
}: {
  brand?: Brand;
  products?: Product[];
  /** Per-tenant id/slug used to namespace this storefront's localStorage. */
  tenantKey?: string;
  /** Link key (slug or id) of the product the /p/<slug> server route resolved,
   *  so a pasted share link paints with the quick-view already open instead of
   *  flashing the catalog first. Undefined on the plain "/" render. */
  initialProduct?: string | null;
  /** Link key of the protocol the /protocols/<key> server route was asked for,
   *  so the Protocols page opens on that protocol. Undefined everywhere else. */
  initialProtocol?: string | null;
  /** Link key of the video the /videos/<key> route was asked for. */
  initialVideo?: string | null;
  /** Rendered inside the store, after the storefront. Only the platform
   *  admin's live-preview frame uses it, to push draft edits in via setTweak. */
  children?: React.ReactNode;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  return (
    <div
      ref={rootRef}
      className="sf-root"
      data-sf-frame={brand?.siteBorder ? "on" : undefined}
      // Store-wide surface style (glass.css). Undefined for classic, so a
      // classic store's markup is unchanged.
      data-sf-ui={uiStyleAttr(brand?.uiStyle)}
      // Scopes boutique.css. Every rule in that sheet is written under
      // .sf-root[data-sf-home="boutique"], which both outranks the base
      // storefront.css selectors (so source order can't silently undo it — the
      // hazard that broke the flush image hero) and keeps it entirely off
      // classic / two-ways tenants.
      data-sf-home={
        isBoutiqueLayout(brand?.homeLayout)
          ? "boutique"
          : isEditorialLayout(brand?.homeLayout)
            ? "editorial"
            : isShowcaseLayout(brand?.homeLayout)
              ? "showcase"
              : isIntlLocalLayout(brand?.homeLayout)
                ? "intl-local"
                : undefined
      }
    >
      <BrandStyle brand={brand} />
      <StoreProvider brand={brand} products={products} tenantKey={tenantKey}>
        <UiStyleSync rootRef={rootRef} />
        <Shell initialProductKey={initialProduct} initialProtocolKey={initialProtocol} initialVideoKey={initialVideo} />
        {children}
      </StoreProvider>
    </div>
  );
}
