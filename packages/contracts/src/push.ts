// Mobile push notifications + native sign-in: request/response contracts
// shared by the API server (apps/server/src/routes/core/push.ts,
// routes/servers/favorites.ts) and the Expo app (apps/native).
import { z } from "zod";

import type { CursorPage } from "./pagination";
import { PUSH_CATEGORIES, type PushCategory } from "./push-limits";

export * from "./push-limits";

/* --------------------------------- sign-in -------------------------------- */

/**
 * Native Steam sign-in (PKCE, RFC 7636/8252). Every custom-scheme callback
 * must send a challenge; the redirect carries only a one-time `?code=`.
 *
 * 1. open `GET /api/auth/steam/sign-in?callbackURL=hype://auth&codeChallenge=<S256(verifier)>&codeChallengeMethod=S256`
 *    in an auth session browser;
 * 2. after Steam, a confirmation page on our origin (account + app name)
 *    links to `hype://auth?code=<48 chars>` — custom schemes are not proof of
 *    which app receives the code, so nothing is handed over without the
 *    user's tap ("Cancel" → `?error=access_denied`);
 * 3. `POST /api/auth/steam/exchange { code, codeVerifier }` (≤ 60 s, single
 *    use) → {@link SteamCodeExchangeResponse}; the session is created only
 *    now. A wrong verifier burns the code.
 */
export const NATIVE_AUTH_CALLBACK = "hype://auth";

/** `POST /api/auth/steam/exchange` body. */
export interface SteamCodeExchangeRequest {
	code: string;
	/** 43–128 chars of `[A-Za-z0-9._~-]`; challenge = base64url(sha256(verifier)). */
	codeVerifier: string;
}

/** `POST /api/auth/steam/exchange` 200 body (never cached, no `Set-Cookie`). */
export interface SteamCodeExchangeResponse {
	/** Session cookie name, e.g. `hype.session_token` (`__Secure-` prefixed over https). */
	cookieName: string;
	expiresAt: string;
	/** Ready-made `Set-Cookie` line: feed it to `@better-auth/expo`'s cookie jar. */
	setCookie: string;
	/** Signed session token = the session cookie's value (send as `Cookie: <cookieName>=<token>`). */
	token: string;
	user: {
		id: string;
		image: string | null;
		name: string;
		steamId: string | null;
	};
}

/* ------------------------------- push tokens ------------------------------ */

/** `ExponentPushToken[…]` / `ExpoPushToken[…]` as returned by `getExpoPushTokenAsync()`. */
export const EXPO_PUSH_TOKEN_RE =
	/^Expo(?:nent)?PushToken\[[A-Za-z0-9_-]{8,200}\]$/;

/** A user keeps at most this many devices; registering an 11th drops the least recently used. */
export const MAX_PUSH_TOKENS_PER_USER = 10;

export const PUSH_PLATFORMS = ["ios", "android"] as const;
export type PushPlatform = (typeof PUSH_PLATFORMS)[number];

export const expoPushTokenSchema = z
	.string()
	.trim()
	.max(256)
	.regex(EXPO_PUSH_TOKEN_RE, "Not an Expo push token");

/** `POST /api/core/push-tokens` body (upsert; safe to call on every app start). */
export const registerPushTokenSchema = z.object({
	/** Free-form label shown in the device list (`expo-device` `deviceName`). */
	deviceName: z.string().trim().max(100).optional(),
	platform: z.enum(PUSH_PLATFORMS),
	token: expoPushTokenSchema,
	/**
	 * True when the player turned push on on this phone, false when the app
	 * registers by itself: a phone removed from another device then stays
	 * removed. Missing (older apps, which cannot tell) counts as true.
	 */
	turnOn: z.boolean().optional(),
});
export type RegisterPushTokenRequest = z.infer<typeof registerPushTokenSchema>;

/** One registered device (the token itself is never returned). */
export interface PushTokenDto {
	createdAt: string;
	deviceName: string;
	id: string;
	lastUsedAt: string;
	platform: PushPlatform;
}

/** `POST /api/core/push-tokens` → 200 */
export interface RegisterPushTokenResponse {
	device: PushTokenDto;
	/** Devices removed to stay within {@link MAX_PUSH_TOKENS_PER_USER}. */
	evicted: number;
	/** The player removed this phone from another device: it was not registered. */
	removed?: boolean;
}

/** `GET /api/core/push-tokens` → 200 (bounded: `nextCursor` is always null). */
export type PushTokenList = CursorPage<PushTokenDto>;

/** `DELETE /api/core/push-tokens/:token` (URL-encoded token or device id) → 200 */
export interface RemovePushTokenResponse {
	removed: boolean;
}

/* ------------------------- notification preferences ----------------------- */

const minuteOfDay = z.number().int().min(0).max(1439);

/** IANA zone name accepted by `Intl.DateTimeFormat` (empty = none; the profile timezone goes first). */
export const timeZoneSchema = z
	.string()
	.trim()
	.max(64)
	.refine((tz) => {
		if (tz === "") {
			return true;
		}
		try {
			return (
				new Intl.DateTimeFormat("en-US", { timeZone: tz }).resolvedOptions()
					.timeZone !== ""
			);
		} catch {
			return false;
		}
	}, "Unknown time zone");

export interface QuietHours {
	enabled: boolean;
	/** Minutes after local midnight (0–1439); `end < start` wraps past midnight. */
	end: number;
	start: number;
	/** IANA zone: the profile's (`settings.timezone`), else the phone's; "" = UTC. */
	timezone: string;
}

/** `GET /api/core/settings/notifications` → 200 (also the PATCH response). */
export interface NotificationPreferences {
	/** Per-category push switch (in-app notifications are always kept). */
	categories: Record<PushCategory, boolean>;
	/**
	 * "Event starting soon" (30 minutes before) for events you answered
	 * Going or Maybe. Off = no reminder at all, in-app or push.
	 */
	eventReminders: boolean;
	/** A guild-only giveaway started in your guild (#6337). Off = no notification at all. */
	guildGiveaways: boolean;
	/** Notifications of the launcher (#1532). */
	launcher: boolean;
	/** The launcher shows nothing while a game runs. */
	launcherQuietInGame: boolean;
	/**
	 * A new vote on the Voting Board, or a forum poll of a player you follow
	 * (#262). Off = no notification at all. The bell only, never a push.
	 */
	newVotes: boolean;
	/** The phone app: master switch for push on every device. */
	push: boolean;
	/** No pushes are sent in this window (they still appear in-app). */
	quietHours: QuietHours;
	/**
	 * Browser and launcher notifications repeat what somebody wrote (a quoted
	 * comment or message). Off: only who wrote. The phone app never repeats it.
	 */
	showPrivateText: boolean;
	/**
	 * "Overcharge Storm soon", 10 minutes before each one (#1973). Off until
	 * the player asks for it.
	 */
	stormReminders: boolean;
	/** The result when a vote or poll you voted in closes. As `newVotes`. */
	voteResults: boolean;
	/**
	 * The shop sells an item on your wishlist again (#4987). Off = no
	 * notification at all.
	 */
	wishlistBack: boolean;
	/** An item on your wishlist goes on sale. As `wishlistBack`. */
	wishlistSale: boolean;
}

/** `PATCH /api/core/settings/notifications` body — every field optional. */
export const updateNotificationPreferencesSchema = z
	.object({
		categories: z.partialRecord(z.enum(PUSH_CATEGORIES), z.boolean()),
		eventReminders: z.boolean(),
		guildGiveaways: z.boolean(),
		launcher: z.boolean(),
		launcherQuietInGame: z.boolean(),
		newVotes: z.boolean(),
		push: z.boolean(),
		quietHours: z
			.object({
				enabled: z.boolean(),
				end: minuteOfDay,
				start: minuteOfDay,
				timezone: timeZoneSchema,
			})
			.partial(),
		showPrivateText: z.boolean(),
		stormReminders: z.boolean(),
		voteResults: z.boolean(),
		wishlistBack: z.boolean(),
		wishlistSale: z.boolean(),
	})
	.partial();
export type UpdateNotificationPreferencesRequest = z.infer<
	typeof updateNotificationPreferencesSchema
>;

/* ------------------------------- web push (#1532) ------------------------- */

/** Browsers one account keeps; one more drops the least recently used. */
export const MAX_WEB_PUSH_PER_USER = 10;

/**
 * The push services of the browsers that support web push. An endpoint is a
 * URL our server posts to, so it is only accepted on one of these hosts.
 */
export const WEB_PUSH_HOSTS = [
	"fcm.googleapis.com",
	"android.googleapis.com",
	// Chrome Beta, Dev and Canary, and Chromium.
	"jmt17.google.com",
	"push.services.mozilla.com",
	"push.apple.com",
	"notify.windows.com",
] as const;

/** True for an https URL on a known push service (or a subdomain of one). */
export function isWebPushEndpoint(value: string): boolean {
	let url: URL;
	try {
		url = new URL(value);
	} catch {
		return false;
	}
	return (
		url.protocol === "https:" &&
		url.port === "" &&
		url.username === "" &&
		url.password === "" &&
		WEB_PUSH_HOSTS.some(
			(host) => url.hostname === host || url.hostname.endsWith(`.${host}`)
		)
	);
}

const webPushEndpointSchema = z
	.string()
	.max(1024)
	.refine(isWebPushEndpoint, "Not a known push service");

/** `POST /api/core/web-push` body: `PushSubscription.toJSON()` plus the device. */
export const registerWebPushSchema = z.object({
	endpoint: webPushEndpointSchema,
	keys: z.object({
		/** 16 bytes, base64url. */
		auth: z.string().regex(/^[\w-]{22}={0,2}$/, "Not a push secret"),
		/** Uncompressed P-256 point (65 bytes), base64url. */
		p256dh: z.string().regex(/^B[\w-]{86}=?$/, "Not a push key"),
	}),
	/** A phone or tablet: never kept quiet for a launcher on the same network. */
	phone: z.boolean(),
});
export type RegisterWebPushRequest = z.infer<typeof registerWebPushSchema>;

/** `POST /api/core/web-push/remove` body. */
export const removeWebPushSchema = z.object({
	endpoint: webPushEndpointSchema,
});
export type RemoveWebPushRequest = z.infer<typeof removeWebPushSchema>;

/** `GET /api/core/web-push` → 200 */
export interface WebPushConfig {
	/** VAPID public key (base64url); null while the server has no keys. */
	publicKey: string | null;
}

/** One notification as a browser or the launcher shows it. */
export interface DeviceNotification {
	body: string;
	id: string;
	title: string;
	/** Same-site path to open. */
	url: string;
}

/**
 * What the service worker (`apps/web/public/sw.js`) receives. `show` carries
 * one group: a single notification with its text, or only the ids of several.
 * `clear` closes notifications that were read somewhere else.
 */
export type WebPushMessage =
	| {
			/** Grouping key (the switch the notifications belong to). */
			group: string;
			/** Name of the group: "3 new Trading notifications". */
			groupLabel: string;
			ids: string[];
			kind: "show";
			/** The text; absent when several arrived together. */
			single?: Omit<DeviceNotification, "id">;
	  }
	| { ids: string[]; kind: "clear" };

/** One item of {@link LauncherNotifications}. */
export interface LauncherNotification {
	body: string;
	category: string;
	createdAt: string;
	group: string;
	groupLabel: string;
	href: string | null;
	id: string;
	title: string;
	type: string;
}

/** `GET /api/core/notifications/launcher?shown=<ids>` → 200 */
export interface LauncherNotifications {
	/** The "Launcher" switch. Off: `items` is empty. */
	enabled: boolean;
	/** Unread, last 10 minutes, oldest first. */
	items: LauncherNotification[];
	/** "Quiet while a game runs". */
	quietInGame: boolean;
	/** Of the `shown` ids: read or deleted since. */
	read: string[];
}

/* ------------------------------ push payloads ----------------------------- */

/**
 * `data` of every push. Only routing info: `url` is a same-site web path
 * (`/trading`, `/tickets/12`, `/servers/<id>`, `/events/<id>`,
 * `/notifications` …) the app maps onto its own screens.
 */
export interface PushData {
	/** Notification category (absent on summary pushes). */
	category?: PushCategory;
	/** In-app notification this push mirrors (mark it read on open). */
	notificationId?: string;
	/** Machine type, e.g. `trade.received`, `server.seeding`, `summary`. */
	type: string;
	url: string;
}

/** Android notification channel the app must create (`setNotificationChannelAsync`). */
export const PUSH_ANDROID_CHANNEL = "default";

/* ----------------------------- favourite servers --------------------------- */

/** `PUT /api/servers/:id/favorite` body (explicit target state; retries are no-ops). */
export const setFavoriteServerSchema = z.object({
	favorited: z.boolean(),
	/** Push when this server starts seeding (default true when favouriting). */
	seedingAlerts: z.boolean().optional(),
});
export type SetFavoriteServerRequest = z.infer<typeof setFavoriteServerSchema>;

export interface FavoriteServerDto {
	address: string;
	createdAt: string;
	/** Latest heartbeat (null when the server never reported). */
	live: {
		bots: number;
		map: string;
		players: number;
		slots: number;
	} | null;
	name: string;
	seedingAlerts: boolean;
	serverId: string;
}

/** `PUT /api/servers/:id/favorite` → 200 */
export interface SetFavoriteServerResponse {
	favorited: boolean;
	seedingAlerts: boolean;
	serverId: string;
}

/** `GET /api/servers/favorites` → 200 (bounded by MAX_FAVORITE_SERVERS: `nextCursor` is always null). */
export type FavoriteServerList = CursorPage<FavoriteServerDto>;

export const MAX_FAVORITE_SERVERS = 50;
