// Mobile push notifications + native sign-in: request/response contracts
// shared by the API server (apps/server/src/routes/core/push.ts,
// routes/servers/favorites.ts) and the Expo app (apps/native).
import { z } from "zod";

import type { CursorPage } from "./pagination";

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
	/^Expo(?:nent)?PushToken\[[A-Za-z0-9_-]{8,200}\]$/u;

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
}

/** `GET /api/core/push-tokens` → 200 (bounded: `nextCursor` is always null). */
export type PushTokenList = CursorPage<PushTokenDto>;

/** `DELETE /api/core/push-tokens/:token` (URL-encoded token or device id) → 200 */
export interface RemovePushTokenResponse {
	removed: boolean;
}

/* ------------------------- notification preferences ----------------------- */

/**
 * Notification categories, each with its own push switch. The one list:
 * `@hype/db` exports it as `NOTIFICATION_CATEGORIES`; `items` is the
 * found-items inbox (`@hype/contracts/found`).
 */
export const PUSH_CATEGORIES = [
	"activity",
	"store",
	"forum",
	"support",
	"system",
	"team",
	"market",
	"trading",
	"casino",
	"items",
] as const;
export type PushCategory = (typeof PUSH_CATEGORIES)[number];

const minuteOfDay = z.number().int().min(0).max(1439);

/** IANA zone name accepted by `Intl.DateTimeFormat` (empty = the profile timezone, else UTC). */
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
	/** IANA zone; "" = the profile timezone (`settings.timezone`), else UTC. */
	timezone: string;
}

/** `GET /api/core/settings/notifications` → 200 (also the PATCH response). */
export interface NotificationPreferences {
	/** Per-category push switch (in-app notifications are always kept). */
	categories: Record<PushCategory, boolean>;
	/** Master switch for push on every device. */
	push: boolean;
	/** No pushes are sent in this window (they still appear in-app). */
	quietHours: QuietHours;
}

/** `PATCH /api/core/settings/notifications` body — every field optional. */
export const updateNotificationPreferencesSchema = z
	.object({
		categories: z.partialRecord(z.enum(PUSH_CATEGORIES), z.boolean()),
		push: z.boolean(),
		quietHours: z
			.object({
				enabled: z.boolean(),
				end: minuteOfDay,
				start: minuteOfDay,
				timezone: timeZoneSchema,
			})
			.partial(),
	})
	.partial();
export type UpdateNotificationPreferencesRequest = z.infer<
	typeof updateNotificationPreferencesSchema
>;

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
