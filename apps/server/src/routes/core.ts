// Work package: core — identity, settings, notifications, sessions, referrals,
// search, presence, onboarding, bans and the home dashboard.
import type { Me } from "@hype/contracts/core";
import { NotificationModel } from "@hype/db";
import { CURRENCY_FIELDS } from "@hype/db/lib/wallet";
import { type Context, Hono } from "hono";

import {
	type AppEnv,
	currentUser,
	type ProfileDoc,
	requireUser,
} from "../lib/http";
import { describe } from "../lib/route-meta";
import { toMeProfileDto } from "../services/core/dto";
import { calculateLevel } from "../services/core/level";
import { seenBadgesOf } from "../services/core/seen-badges";
import { isPlus } from "../services/core/settings";
import { accountDataRoutes } from "./core/account-data";
import { ageRoutes, ageStatusOf } from "./core/age";
import { clientErrorRoutes } from "./core/client-errors";
import { emailSettingsRoutes, emailUnsubscribeRoutes } from "./core/email";
import { emailHatRoutes } from "./core/email-hat";
import { flagsRoutes } from "./core/flags";
import { homeRoutes } from "./core/home";
import { legacyLinkRoutes } from "./core/legacy-links";
import { notificationsRoutes } from "./core/notifications";
import { notificationPrefsRoutes, pushTokenRoutes } from "./core/push";
import { referralsRoutes } from "./core/referrals";
import { meResponse } from "./core/schemas";
import { searchRoutes } from "./core/search";
import { seenBadgesRoutes } from "./core/seen-badges";
import { sessionsRoutes } from "./core/sessions";
import { settingsRoutes } from "./core/settings";

/** Balances object from a profile (`credits` in cents). */
export const balancesOf = (profile: ProfileDoc | null) =>
	Object.fromEntries(
		CURRENCY_FIELDS.map((c) => [c, profile?.[c] ?? 0])
	) as Record<(typeof CURRENCY_FIELDS)[number], number>;

/** The `/me` DTO for a signed-in request. */
async function meDto(c: Context<AppEnv>): Promise<Me> {
	const user = currentUser(c);
	const profile = c.get("profile");
	const [unreadNotifications, unviewedNotifications] = await Promise.all([
		NotificationModel.countDocuments({ read: false, recipientId: user.id }),
		NotificationModel.countDocuments({
			recipientId: user.id,
			viewed: false,
		}),
	]);
	return {
		age: ageStatusOf(user),
		balances: balancesOf(profile),
		level: calculateLevel(profile?.score ?? 0),
		plus: isPlus(profile, user.role),
		profile: profile ? toMeProfileDto(profile) : null,
		seenBadges: seenBadgesOf(profile),
		unreadNotifications,
		unviewedNotifications,
		user: {
			id: user.id,
			image: user.image ?? null,
			name: user.name,
			role: user.role ?? "user",
			steamId: (user.steamId as string | undefined) ?? null,
		},
	};
}

export const coreRoutes = new Hono<AppEnv>()
	/** GET /api/core/me → { user, profile, balances, unreadNotifications, unviewedNotifications, level, plus } (401 when signed out). */
	.get(
		"/me",
		describe({
			response: meResponse,
			summary: "Current user, balances and counters",
		}),
		requireUser,
		async (c) => c.json(await meDto(c))
	)
	/**
	 * GET /api/core/viewer → the `/me` DTO, or `null` (200) when signed out.
	 * Used by the web shell, which must not log a 401 on every anonymous view.
	 */
	.get(
		"/viewer",
		describe({
			response: meResponse.nullable(),
			summary: "Current user, or null when signed out",
		}),
		async (c) => c.json(c.get("user") ? await meDto(c) : null)
	)
	.route("/age", ageRoutes)
	.route("/notifications", notificationsRoutes)
	.route("/push-tokens", pushTokenRoutes)
	.route("/settings/notifications", notificationPrefsRoutes)
	.route("/settings/email", emailSettingsRoutes)
	.route("/email", emailUnsubscribeRoutes)
	.route("/email", emailHatRoutes)
	.route("/settings", settingsRoutes)
	.route("/seen-badges", seenBadgesRoutes)
	.route("/sessions", sessionsRoutes)
	.route("/account", accountDataRoutes)
	.route("/referrals", referralsRoutes)
	.route("/search", searchRoutes)
	.route("/legacy", legacyLinkRoutes)
	.route("/flags", flagsRoutes)
	.route("/", clientErrorRoutes)
	.route("/", homeRoutes);
