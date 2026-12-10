import type { MyReferralResponse } from "@contract";
import type { DropsResponse, EndDropResponse, JoinMode, ProtocolsResponse,
  GroupBuyBroadcastRequest,
  GroupBuyBroadcastResponse,
  LiveGroupBuyResponse,
  ChannelDetailResponse,
  ChannelMuteRequest,
  ChannelMuteResponse,
  ChannelInput,
  CommunityChannel,
  CommunityDrop,
  CommunityMessage,
  CommunityTopic,
  DropInput,
  EditMessageRequest,
  InboxResponse,
  MarkReadRequest,
  MembersResponse,
  MemberStatus,
  FlagActionRequest,
  FlagStatus,
  MemberSanctionRequest,
  ModerationResponse,
  ModerationSettingsRequest,
  ModerationSettingsView,
  SavedRepliesResponse,
  SavedReplyRequest,
  MemberUpdateRequest,
  WelcomeMessage,
  WelcomeRequest,
  VideoConfirmRequest,
  VideoUploadTicket,
  MessagesResponse,
  OpenDmResponse,
  ProfileResponse,
  ProfileUpdateRequest,
  ReapplyRequest,
  ReviewMemberRequest,
  SearchResponse,
  SendMessageRequest,
  SharedResponse,
  SharedTab,
  ThreadType,
  TopicInput,
  UploadResponse,
  CustomerDetailResponse,
  CustomerListResponse,
  CustomerSort,
  DashboardResponse,
  DashboardGroupBuyResponse,
  InsightsQuery,
  InsightsRange,
  InsightsResponse,
  LiveResponse,
  PresenceBeatRequest,
  DeviceResponse,
  LoginChoiceResponse,
  LoginRequest,
  GuestStartRequest,
  LoginResponse,
  MeResponse,
  AccountProfileView,
  AccountProfileUpdateRequest,
  DeleteAccountResponse,
  OrderDetail,
  OrderFilterKey,
  OrderListResponse,
  OrderPaymentFilter,
  OrderUpdateRequest,
  OrderEditRequest,
  OrderEditView,
  ProductListResponse,
  ProductRow,
  ProductUpdateRequest,
  RegisterDeviceRequest,
  RegisterRequest,
  StorePreview,
  TokenPair,
  CommunityTagsResponse,
  CommunityTagsUpdateRequest,
  TrackerOrderVialsResponse,
  TrackerStoreGuidesResponse,
  TrackerSyncRequest,
  PromoOptInRequest,
  PromoOptInResponse,
  PromoPushRequest,
  PromoPushSent,
  PromoPushStatus,
  AppPromoRequest,
  AppPromoResponse,
  TrackerSyncResponse,
} from "@contract";
import { api, apiUpload, type UploadFile } from "./client";

/** Typed calls for every /api/mobile/v1 route. */

export const authApi = {
  login: (body: LoginRequest) =>
    // Sign-in checks the password against every store the email opens (two
    // scrypts each) before issuing a session — slower than a normal call.
    api<LoginResponse | LoginChoiceResponse>("/auth/login", {
      method: "POST",
      body,
      auth: false,
      retryable: true,
      timeoutMs: 45_000,
    }),
  /** Never retried: a resend after a lost answer would meet "email taken". */
  register: (body: RegisterRequest) =>
    api<LoginResponse>("/auth/register", { method: "POST", body, auth: false, timeoutMs: 45_000 }),
  /** Continue as a guest of `store` (no account; sign up later keeps the orders). Never retried: a resend would make a second guest. */
  guest: (store: string) =>
    api<LoginResponse>("/auth/guest", { method: "POST", body: { store } satisfies GuestStartRequest, auth: false }),
  refresh: (refreshToken: string) =>
    api<TokenPair>("/auth/refresh", { method: "POST", body: { refreshToken }, auth: false }),
  logout: (accessToken: string | null, refreshToken: string | null) =>
    api<{ signedOut: true }>("/auth/logout", {
      method: "POST",
      body: { refreshToken },
      auth: false,
      token: accessToken ?? undefined,
    }),
};

/** Public — the store a shared app link points at (no session needed). */
export const storesApi = {
  preview: (identifier: string) =>
    api<StorePreview>(`/stores/${encodeURIComponent(identifier)}`, { auth: false }),
};

export const meApi = {
  get: () => api<MeResponse>("/me"),
  changePassword: (currentPassword: string, newPassword: string) =>
    api<{ changed: true }>("/account/password", { method: "POST", body: { currentPassword, newPassword } }),
  /** Your own name, nickname and photo — every kind of account. */
  profile: () => api<AccountProfileView>("/account/profile"),
  updateProfile: (body: AccountProfileUpdateRequest) => api<AccountProfileView>("/account/profile", { method: "PATCH", body }),
  uploadPhoto: (file: UploadFile) => apiUpload<AccountProfileView>("/account/profile/photo", "file", file),
  removePhoto: () => api<AccountProfileView>("/account/profile/photo", { method: "DELETE" }),
  /**
   * Start deleting this account (Apple 5.1.1(v)). Never retried: a resend
   * after a lost answer would only meet an already-revoked session.
   */
  deleteAccount: (password: string) =>
    api<DeleteAccountResponse>("/account/delete", { method: "POST", body: { password }, retryable: false }),
};

export const dashboardApi = {
  get: () => api<DashboardResponse>("/dashboard"),
  /** The website dashboard's Group Buy card (heavier — not polled with /dashboard). */
  groupBuy: () => api<DashboardGroupBuyResponse>("/dashboard/group-buy"),
};

/** A preset alone, or a full query (custom dates, view-by, comparison). */
function insightsParams(q: InsightsRange | InsightsQuery): string {
  const query: InsightsQuery = typeof q === "string" ? { range: q } : q;
  const params = new URLSearchParams({ range: query.range });
  if (query.range === "custom" && query.from && query.to) {
    params.set("from", query.from);
    params.set("to", query.to);
  }
  if (query.granularity) params.set("granularity", query.granularity);
  if (query.compare) params.set("compare", query.compare);
  return params.toString();
}

export const insightsApi = {
  get: (q: InsightsRange | InsightsQuery) => api<InsightsResponse>(`/insights?${insightsParams(q)}`),
};

/** "Live now": the admin's snapshot, and the customer app's heartbeat. */
export const liveApi = {
  get: () => api<LiveResponse>("/live"),
};

export const presenceApi = {
  beat: (body: PresenceBeatRequest) => api<{ recorded: boolean }>("/presence", { method: "POST", body }),
};

export type CustomerFilterKey = "all" | "new" | "returning" | "loyal" | "lapsed";

export const customersApi = {
  list: (q: string, sort: CustomerSort, segment: CustomerFilterKey) => {
    const params = new URLSearchParams({ sort });
    if (q.trim()) params.set("q", q.trim());
    if (segment !== "all") params.set("segment", segment);
    return api<CustomerListResponse>(`/customers?${params.toString()}`);
  },
  get: (key: string) => api<CustomerDetailResponse>(`/customers/${encodeURIComponent(key)}`),
};

/**
 * Where an order list looks beyond its status tab: the payment chip, a
 * group-buy folder (a round id or OUTSIDE_FOLDER — filed like the web Orders
 * hub) or a stamped round. Omitted parts = the whole store, every payment.
 */
export type OrderListView = {
  payment?: OrderPaymentFilter;
  folder?: string | null;
  round?: string | null;
  /** Page size (server caps it at 50). */
  limit?: number;
};

export const ordersApi = {
  list: (filter: OrderFilterKey, q: string, cursor: string | null, view: OrderListView = {}) => {
    const params = new URLSearchParams({ filter });
    if (q.trim()) params.set("q", q.trim());
    if (cursor) params.set("cursor", cursor);
    if (view.payment && view.payment !== "all") params.set("payment", view.payment);
    if (view.folder) params.set("folder", view.folder);
    if (view.round) params.set("round", view.round);
    if (view.limit) params.set("limit", String(view.limit));
    return api<OrderListResponse>(`/orders?${params.toString()}`);
  },
  get: (id: string) => api<OrderDetail>(`/orders/${encodeURIComponent(id)}`),
  update: (id: string, body: OrderUpdateRequest) =>
    api<OrderDetail>(`/orders/${encodeURIComponent(id)}`, { method: "PATCH", body }),
  /** The order editor's raw data (items, contact, address, addable products). */
  editView: (id: string) => api<OrderEditView>(`/orders/${encodeURIComponent(id)}/edit`),
  /** Save an edit (add / change / remove items, contact, address) — same engine as the website. */
  edit: (id: string, body: OrderEditRequest) =>
    api<OrderDetail>(`/orders/${encodeURIComponent(id)}/edit`, { method: "POST", body }),
  trash: (id: string) => api<{ trashed: true }>(`/orders/${encodeURIComponent(id)}/trash`, { method: "POST" }),
  restore: (id: string) =>
    api<{ restored: true }>(`/orders/${encodeURIComponent(id)}/trash`, { method: "DELETE" }),
};

export const productsApi = {
  list: () => api<ProductListResponse>("/products"),
  update: (id: string, body: ProductUpdateRequest) =>
    api<ProductRow>(`/products/${encodeURIComponent(id)}`, { method: "PATCH", body }),
};

export const storeApi = {
  setOpen: (open: boolean) => api<{ open: boolean }>("/store-status", { method: "PUT", body: { open } }),
};

export const devicesApi = {
  register: (body: RegisterDeviceRequest) => api<DeviceResponse>("/devices", { method: "POST", body }),
  unregister: (expoPushToken: string) =>
    api<DeviceResponse>("/devices", { method: "DELETE", body: { expoPushToken } }),
};

const enc = encodeURIComponent;
const threadPath = (type: ThreadType, id: string) => `/community/threads/${type}/${enc(id)}`;

export type SearchScope = { scope: "everywhere" } | { scope: "thread"; type: ThreadType; id: string };

/** Community (customers + store team): see docs/mobile-admin/COMMUNITY.md. */
export const communityApi = {
  inbox: () => api<InboxResponse>("/community/inbox"),
  channel: (id: string) => api<ChannelDetailResponse>(`/community/channels/${enc(id)}`),
  createChannel: (body: ChannelInput) => api<CommunityChannel>("/community/channels", { method: "POST", body }),
  updateChannel: (id: string, body: ChannelInput) =>
    api<CommunityChannel>(`/community/channels/${enc(id)}`, { method: "PATCH", body }),
  deleteChannel: (id: string) => api<{ deleted: true }>(`/community/channels/${enc(id)}`, { method: "DELETE" }),
  /** Silence (or resume) this channel's chat notifications on my phones — mine alone. */
  muteChannel: (id: string, body: ChannelMuteRequest) =>
    api<ChannelMuteResponse>(`/community/channels/${enc(id)}/mute`, { method: "PUT", body }),
  createTopic: (channelId: string, body: TopicInput) =>
    api<CommunityTopic>(`/community/channels/${enc(channelId)}/topics`, { method: "POST", body }),
  updateTopic: (id: string, body: TopicInput) =>
    api<CommunityTopic>(`/community/topics/${enc(id)}`, { method: "PATCH", body }),
  deleteTopic: (id: string) => api<{ deleted: true }>(`/community/topics/${enc(id)}`, { method: "DELETE" }),

  messages: (type: ThreadType, id: string, cursor?: { before?: string; after?: string }) => {
    const params = new URLSearchParams();
    if (cursor?.before) params.set("before", cursor.before);
    if (cursor?.after) params.set("after", cursor.after);
    const qs = params.toString();
    return api<MessagesResponse>(`${threadPath(type, id)}/messages${qs ? `?${qs}` : ""}`);
  },
  /** Safe to retry: the server de-duplicates on clientId. */
  send: (type: ThreadType, id: string, body: SendMessageRequest) =>
    api<CommunityMessage>(`${threadPath(type, id)}/messages`, { method: "POST", body, retryable: true }),
  editMessage: (id: string, body: EditMessageRequest) =>
    api<CommunityMessage>(`/community/messages/${enc(id)}`, { method: "PATCH", body }),
  deleteMessage: (id: string) =>
    api<CommunityMessage>(`/community/messages/${enc(id)}`, { method: "DELETE" }),
  markRead: (type: ThreadType, id: string, body: MarkReadRequest) =>
    api<{ read: true }>(`${threadPath(type, id)}/read`, { method: "POST", body, retryable: true }),

  search: (q: string, where: SearchScope) => {
    const params = new URLSearchParams({ q, scope: where.scope });
    if (where.scope === "thread") {
      params.set("type", where.type);
      params.set("id", where.id);
    }
    return api<SearchResponse>(`/community/search?${params.toString()}`);
  },
  shared: (type: ThreadType, id: string, tab: SharedTab) =>
    api<SharedResponse>(`${threadPath(type, id)}/shared?tab=${tab}`),

  openDm: (peerKey: string) => api<OpenDmResponse>("/community/dms", { method: "POST", body: { peerKey }, retryable: true }),
  profile: () => api<ProfileResponse>("/community/profile"),
  updateProfile: (body: ProfileUpdateRequest) => api<ProfileResponse>("/community/profile", { method: "PATCH", body }),
  profileOf: (key: string) => api<ProfileResponse>(`/community/profiles/${enc(key)}`),
  upload: (file: UploadFile, signal?: AbortSignal) => apiUpload<UploadResponse>("/community/uploads", "file", file, signal),
  /** Team only: a signed ticket to upload a video straight to the media host (or "inline"). */
  videoTicket: (name: string) => api<VideoUploadTicket>("/community/uploads/video", { method: "POST", body: { name } }),
  /** Team only: record a direct video upload once the server has checked it. */
  confirmVideo: (body: VideoConfirmRequest) => api<UploadResponse>("/community/uploads/video/confirm", { method: "POST", body }),

  drops: () => api<DropsResponse>("/community/drops").then((r) => r.drops),
  createDrop: (body: DropInput) => api<CommunityDrop>("/community/drops", { method: "POST", body }),
  endDrop: (id: string) => api<EndDropResponse>(`/community/drops/${enc(id)}/end`, { method: "POST" }),
  liveGroupBuy: () => api<LiveGroupBuyResponse>("/community/group-buy"),
  /** Idempotent on body.clientId (per channel), so a retry never posts twice. */
  broadcastGroupBuy: (body: GroupBuyBroadcastRequest) =>
    api<GroupBuyBroadcastResponse>("/community/group-buy/broadcast", { method: "POST", body, retryable: true }),

  members: (status: MemberStatus) => api<MembersResponse>(`/community/members?status=${status}`),
  /** One member's full card (store team). */
  memberDetail: (customerId: string) => api<import("@contract").MemberDetail>(`/community/members/${enc(customerId)}`),
  /** Store team: give a member a new password (omit `password` to generate one). Shown once. */
  resetMemberPassword: (customerId: string, password?: string) =>
    api<import("@contract").MemberPasswordResponse>(`/community/members/${enc(customerId)}/password`, {
      method: "POST",
      body: password ? { password } : {},
      retryable: false,
    }),
  review: (customerId: string, body: ReviewMemberRequest) =>
    api<{ reviewed: true }>(`/community/members/${enc(customerId)}/review`, { method: "POST", body }),
  setJoinMode: (joinMode: JoinMode) => api<{ joinMode: JoinMode }>("/community/members", { method: "PATCH", body: { joinMode } }),
  /** The DMs sent once, in order, to each new member. */
  setWelcome: (welcome: WelcomeRequest["welcome"]) => api<{ welcome: WelcomeMessage }>("/community/members", { method: "PATCH", body: { welcome } }),
  /** Verified resellers see channels whose audience is "resellers"; admins help run the community. */
  updateMember: (customerId: string, body: MemberUpdateRequest) =>
    api<{ customerId: string; verifiedReseller?: boolean; isAdmin?: boolean }>(`/community/members/${enc(customerId)}`, { method: "PATCH", body }),
  /** The look of the Admin and Verified reseller tags (the team and community admins). */
  updateTags: (tags: CommunityTagsUpdateRequest["tags"]) => api<CommunityTagsResponse>("/community/tags", { method: "PATCH", body: { tags } }),
  reapply: (body: ReapplyRequest) => api<{ membership: "pending" | "approved" }>("/community/reapply", { method: "POST", body }),
  protocols: () => api<ProtocolsResponse>("/community/protocols").then((r) => r.protocols),
  /** Safety bot (moderators): the flagged-message queue and its settings. */
  moderation: (status: FlagStatus) => api<ModerationResponse>(`/community/moderation?status=${status}`),
  setModeration: (body: ModerationSettingsRequest) => api<ModerationSettingsView>("/community/moderation", { method: "PATCH", body }),
  reviewFlag: (flagId: string, body: FlagActionRequest) =>
    api<{ status: FlagStatus }>(`/community/moderation/flags/${enc(flagId)}`, { method: "POST", body }),
  /** ban = out of the community AND the login is refused; unban gives both back. */
  sanction: (customerId: string, body: MemberSanctionRequest) =>
    api<{ customerId: string; muted: boolean; banned: boolean }>(`/community/members/${enc(customerId)}/sanction`, { method: "POST", body }),
  /** The store team's shared quick answers (moderators). Every write answers with the whole list. */
  savedReplies: () => api<SavedRepliesResponse>("/community/saved-replies"),
  createSavedReply: (body: SavedReplyRequest) => api<SavedRepliesResponse>("/community/saved-replies", { method: "POST", body }),
  updateSavedReply: (id: string, body: SavedReplyRequest) => api<SavedRepliesResponse>(`/community/saved-replies/${enc(id)}`, { method: "PATCH", body }),
  deleteSavedReply: (id: string) => api<SavedRepliesResponse>(`/community/saved-replies/${enc(id)}`, { method: "DELETE" }),
};

/**
 * Peptide Tracker (customer app, docs/mobile-admin/TRACKER.md §5). 404 = the
 * store's tracker grant is off; 403 = not a customer session.
 */
export const trackerApi = {
  /** Push local changes, pull everything newer than the cursor. Idempotent on record ids, so safe to resend. */
  sync: (body: TrackerSyncRequest) => api<TrackerSyncResponse>("/tracker/sync", { method: "POST", body, retryable: true }),
  /** Delivered order lines the buyer may turn into vials. */
  orderVials: () => api<TrackerOrderVialsResponse>("/tracker/order-vials").then((r) => r.vials),
  /** The store's protocol guides (only when guide import is granted). */
  storeGuides: () => api<TrackerStoreGuidesResponse>("/tracker/store-guides").then((r) => r.guides),
};

/** The website's "Get our app" bar (server: lib/storefront/app-promo.ts). Store team. */
export const appPromoApi = {
  set: (enabled: boolean) => api<AppPromoResponse>("/admin/app-promo", { method: "PUT", body: { enabled } satisfies AppPromoRequest, retryable: true }),
};

/** Store promo & event notifications (server: lib/mobile/promo-push.ts). */
export const promoApi = {
  /** Team: who'll get it, sends left today, recent sends. */
  status: () => api<PromoPushStatus>("/promo-push"),
  /** Team: send one. Never retried — a resend would notify customers twice. */
  send: (body: PromoPushRequest) => api<PromoPushSent>("/promo-push", { method: "POST", body }),
  /** Customer: turn "Promos & events" on or off for this account. */
  setOptIn: (on: boolean) => api<PromoOptInResponse>("/account/promo-push", { method: "PUT", body: { on } satisfies PromoOptInRequest, retryable: true }),
};

/**
 * React Query keys. Every key starts with the SESSION scope (store + account),
 * so one store's cached data can never be served to another — and signing out
 * clears the whole cache anyway.
 */
/** Customer referrals: the signed-in customer's code, share text and rewards. */
export const referralsApi = {
  mine: () => api<MyReferralResponse>("/referrals"),
};

export const qk = {
  scope: (scope: string) => [scope] as const,
  referrals: (scope: string) => [scope, "referrals"] as const,
  me: (scope: string) => [scope, "me"] as const,
  dashboard: (scope: string) => [scope, "dashboard"] as const,
  /** Under `dashboard`, so anything that refreshes Home refreshes the card too. */
  dashboardGroupBuy: (scope: string) => [scope, "dashboard", "group-buy"] as const,
  orders: (scope: string, filter: OrderFilterKey, q: string, view: OrderListView = {}) =>
    [scope, "orders", filter, q, view.payment ?? "all", view.folder ?? "", view.round ?? ""] as const,
  ordersAll: (scope: string) => [scope, "orders"] as const,
  order: (scope: string, id: string) => [scope, "order", id] as const,
  orderEdit: (scope: string, id: string) => [scope, "order-edit", id] as const,
  products: (scope: string) => [scope, "products"] as const,
  insights: (scope: string, q: InsightsRange | InsightsQuery) =>
    typeof q === "string"
      ? ([scope, "insights", q] as const)
      : ([scope, "insights", q.range, q.from ?? "", q.to ?? "", q.granularity ?? "", q.compare ?? ""] as const),
  insightsAll: (scope: string) => [scope, "insights"] as const,
  live: (scope: string) => [scope, "live"] as const,
  customers: (scope: string, q: string, sort: CustomerSort, segment: CustomerFilterKey) =>
    [scope, "customers", q, sort, segment] as const,
  customersAll: (scope: string) => [scope, "customers"] as const,
  customer: (scope: string, key: string) => [scope, "customer", key] as const,
  community: (scope: string) => [scope, "community"] as const,
  communityInbox: (scope: string) => [scope, "community", "inbox"] as const,
  communityChannel: (scope: string, id: string) => [scope, "community", "channel", id] as const,
  communityThread: (scope: string, type: ThreadType, id: string) => [scope, "community", "thread", type, id] as const,
  communitySearch: (scope: string, q: string, where: string) => [scope, "community", "search", where, q] as const,
  communityShared: (scope: string, type: ThreadType, id: string, tab: SharedTab) =>
    [scope, "community", "shared", type, id, tab] as const,
  communityProfile: (scope: string, key: string) => [scope, "community", "profile", key] as const,
  communityDrops: (scope: string) => [scope, "community", "drops"] as const,
  communityGroupBuy: (scope: string) => [scope, "community", "group-buy"] as const,
  communityProtocols: (scope: string) => [scope, "community", "protocols"] as const,
  communityMembers: (scope: string, status: MemberStatus) => [scope, "community", "members", status] as const,
  communityMembersAll: (scope: string) => [scope, "community", "members"] as const,
  communityModeration: (scope: string, status: FlagStatus) => [scope, "community", "moderation", status] as const,
  communityModerationAll: (scope: string) => [scope, "community", "moderation"] as const,
  communitySavedReplies: (scope: string) => [scope, "community", "saved-replies"] as const,
  trackerOrderVials: (scope: string) => [scope, "tracker", "order-vials"] as const,
  trackerStoreGuides: (scope: string) => [scope, "tracker", "store-guides"] as const,
  promoPush: (scope: string) => [scope, "promo-push"] as const,
};
