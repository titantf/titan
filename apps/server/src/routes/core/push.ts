// Mobile push: device registry (/api/core/push-tokens) and notification
// preferences (/api/core/settings/notifications). Contracts: @hype/contracts/push.
import {
	expoPushTokenSchema,
	type NotificationPreferences,
	registerPushTokenSchema,
	updateNotificationPreferencesSchema,
} from "@hype/contracts/push";
import { ProfileModel } from "@hype/db";
import { Hono } from "hono";
import { z } from "zod";

import {
	type AppEnv,
	currentProfile,
	currentUser,
	HttpError,
	rateLimit,
	requireUser,
	validate,
} from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import {
	prefsUpdate,
	quietZoneOf,
	resolvePrefs,
} from "../../services/push/prefs";
import {
	listPushTokens,
	registerPushToken,
	removePushToken,
} from "../../services/push/tokens";

const deviceSchema = z.object({
	createdAt: z.string(),
	deviceName: z.string(),
	id: z.string(),
	lastUsedAt: z.string(),
	platform: z.enum(["ios", "android"]),
});

const prefsSchema = z.object({
	categories: z.record(z.string(), z.boolean()),
	eventReminders: z.boolean(),
	guildGiveaways: z.boolean(),
	launcher: z.boolean(),
	launcherQuietInGame: z.boolean(),
	newVotes: z.boolean(),
	push: z.boolean(),
	quietHours: z.object({
		enabled: z.boolean(),
		end: z.number().int(),
		start: z.number().int(),
		timezone: z.string(),
	}),
	showPrivateText: z.boolean(),
	stormReminders: z.boolean(),
	voteResults: z.boolean(),
	wishlistBack: z.boolean(),
	wishlistSale: z.boolean(),
});

const deviceParam = z.object({
	token: z.union([
		expoPushTokenSchema,
		z.string().regex(/^[a-f0-9]{24}$/i, "Not a device id"),
	]),
});

export const pushTokenRoutes = new Hono<AppEnv>()
	/**
	 * GET /api/core/push-tokens → CursorPage<PushTokenDto> (bounded by
	 * MAX_PUSH_TOKENS_PER_USER, so `nextCursor` is always null; tokens are
	 * never returned).
	 */
	.get(
		"/",
		describe({
			response: z.object({
				items: z.array(deviceSchema),
				nextCursor: z.null(),
			}),
			summary: "Registered push devices",
		}),
		requireUser,
		async (c) =>
			c.json({
				items: await listPushTokens(currentUser(c).id),
				nextCursor: null,
			})
	)
	/**
	 * POST /api/core/push-tokens { token, platform, deviceName?, turnOn? } —
	 * register (upsert) this device. Call on every app start / token change; at
	 * most 10 devices per user (least recently used dropped). `removed`: the
	 * player removed this phone from another device, and it stays removed.
	 */
	.post(
		"/",
		describe({
			response: z.object({
				device: deviceSchema,
				evicted: z.number().int(),
				removed: z.boolean().optional(),
			}),
			summary: "Register a push device",
		}),
		requireUser,
		rateLimit({ key: "core.push-tokens", max: 20, windowMs: 60 * 60_000 }),
		idempotent({ required: false }),
		validate("json", registerPushTokenSchema),
		async (c) =>
			c.json(
				await registerPushToken(
					{
						sessionId: c.get("session")?.id ?? null,
						userId: currentUser(c).id,
					},
					c.req.valid("json")
				)
			)
	)
	/**
	 * DELETE /api/core/push-tokens/:token — unregister by URL-encoded Expo
	 * token (sign-out on the device) or by device id. Idempotent: `removed`
	 * is false when nothing matched.
	 */
	.delete(
		"/:token",
		describe({
			response: z.object({ removed: z.boolean() }),
			summary: "Unregister a push device",
		}),
		requireUser,
		rateLimit({
			key: "core.push-tokens.delete",
			max: 60,
			windowMs: 60 * 60_000,
		}),
		idempotent({ required: false }),
		validate("param", deviceParam),
		async (c) =>
			c.json({
				removed: await removePushToken(
					{
						sessionId: c.get("session")?.id ?? null,
						userId: currentUser(c).id,
					},
					c.req.valid("param").token
				),
			})
	);

async function loadPrefs(userId: string): Promise<NotificationPreferences> {
	const profile = await ProfileModel.findOne({ userId })
		.select({ notificationPrefs: 1, "settings.timezone": 1 })
		.lean();
	if (!profile) {
		throw new HttpError(404, "PROFILE_NOT_FOUND", "Profile not found");
	}
	const prefs = resolvePrefs(profile.notificationPrefs);
	const timezone = quietZoneOf(prefs, profile.settings?.timezone);
	return { ...prefs, quietHours: { ...prefs.quietHours, timezone } };
}

export const notificationPrefsRoutes = new Hono<AppEnv>()
	/** GET /api/core/settings/notifications → NotificationPreferences */
	.get(
		"/",
		describe({
			response: prefsSchema,
			summary: "Notification preferences",
		}),
		requireUser,
		async (c) => c.json(await loadPrefs(currentUser(c).id))
	)
	/**
	 * PATCH /api/core/settings/notifications { push?, launcher?,
	 * launcherQuietInGame?, showPrivateText?, eventReminders?, guildGiveaways?, newVotes?, voteResults?,
	 * wishlistBack?, wishlistSale?, stormReminders?, categories?: { <category>: bool }, quietHours?: { enabled?, start?, end?, timezone? } } → NotificationPreferences.
	 * Explicit target values, so a retry is harmless.
	 */
	.patch(
		"/",
		describe({
			response: prefsSchema,
			summary: "Update notification preferences",
		}),
		requireUser,
		rateLimit({
			key: "core.notification-prefs",
			max: 120,
			windowMs: 60 * 60_000,
		}),
		validate("json", updateNotificationPreferencesSchema),
		async (c) => {
			const profile = currentProfile(c);
			const $set = prefsUpdate(c.req.valid("json"));
			if (Object.keys($set).length > 0) {
				await ProfileModel.updateOne({ _id: profile._id }, { $set });
			}
			return c.json(await loadPrefs(currentUser(c).id));
		}
	);
