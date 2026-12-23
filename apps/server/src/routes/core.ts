// Work package: core — identity, settings, notifications, sessions, referrals,
// search, presence, onboarding, bans and the home dashboard.
import type { Me } from "@hype/contracts/core";
import { NotificationModel } from "@hype/db";
import { CURRENCY_FIELDS } from "@hype/db/lib/wallet";
import { type Context, Hono } from "hono";

import { ageBracketOf } from "../lib/age-gate";
import { requestBanLockout } from "../lib/ban-gate";
import {
	type AppEnv,
	currentUser,
	type ProfileDoc,
	requireUser,
} from "../lib/http";
import { isInGame } from "../lib/in-game/session";
import { describe } from "../lib/route-meta";
import { toMeProfileDto } from "../services/core/dto";
import { contributorMarksByUserId } from "../services/core/player-marks";
import { seenBadgesOf } from "../services/core/seen-badges";
import { isPlus } from "../services/core/settings";
import { rebirthsOf, shownLevel } from "../services/core/shown-level";
import { showsSiteAds } from "../services/core/site-ads";
import { flairRefOf } from "../services/flair/ref";
import { newCopyCount } from "../services/inventory/new-copies";
import { playingOf } from "../services/social/playing";
import { accountDataRoutes } from "./core/account-data";
import { ageRoutes, ageStatusOf } from "./core/age";
import { avatarRoutes } from "./core/avatar";
import { banAppealRoutes } from "./core/ban-appeal";
import { banBoardRoutes } from "./core/bans";
import { clientErrorRoutes } from "./core/client-errors";
import { connectionsRoutes } from "./core/connections";
import { emailSettingsRoutes, emailUnsubscribeRoutes } from "./core/email";
import { emailHatRoutes } from "./core/email-hat";
import { flagsRoutes } from "./core/flags";
import { homeRoutes } from "./core/home";
import { launcherPacksRoutes } from "./core/launcher-packs";
import { legacyLinkRoutes } from "./core/legacy-links";
import { notificationsRoutes } from "./core/notifications";
import { playerSettingsRoutes } from "./core/player-settings";
import { notificationPrefsRoutes, pushTokenRoutes } from "./core/push";
import { referralsRoutes } from "./core/referrals";
import { meResponse } from "./core/schemas";
import { searchRoutes } from "./core/search";
import { seenBadgesRoutes } from "./core/seen-badges";
import { sessionsRoutes } from "./core/sessions";
import { settingsRoutes } from "./core/settings";
import { twoStepRoutes } from "./core/two-step";
import { webPushRoutes } from "./core/web-push";

/** Balances object from a profile (`credits` in cents). */
export const balancesOf = (profile: ProfileDoc | null) =>
	Object.fromEntries(
		CURRENCY_FIELDS.map((c) => [c, profile?.[c] ?? 0])
	) as Record<(typeof CURRENCY_FIELDS)[number], number>;

/** The `/me` DTO for a signed-in request. */
async function meDto(c: Context<AppEnv>): Promise<Me> {
	const user = currentUser(c);
	const profile = c.get("profile");
	const gate = c.get("staffGate");
	const { level, progress } = shownLevel(profile);
	const plus = isPlus(profile, gate?.role ?? user.role);
	const [
		ban,
		contributors,
		newItems,
		unreadNotifications,
		unviewedNotifications,
	] = await Promise.all([
		requestBanLockout(c),
		contributorMarksByUserId([user.id]),
		// The count on the Inventory row (#226).
		newCopyCount(user.id),
		NotificationModel.countDocuments({ read: false, recipientId: user.id }),
		NotificationModel.countDocuments({
			recipientId: user.id,
			viewed: false,
		}),
	]);
	return {
		age: ageStatusOf(user),
		balances: balancesOf(profile),
		// The ban screen in place of every page (#835, lib/ban-gate.ts).
		ban,
		// The diamond beside the player's own name in the menus (#766).
		contributor: contributors.get(user.id) ?? null,
		// The account button wears what the player's posts wear (#1604).
		flair: flairRefOf(profile),
		// The web shell offers "Continue with Steam" where it is needed (#1561).
		...(isInGame(c) ? { inGame: true } : {}),
		level,
		levelProgress: progress,
		newItems,
		// The launcher's "Playing on" line (#758): the game session's status.
		playing: profile ? playingOf(profile) : null,
		plus,
		profile: profile ? toMeProfileDto(profile) : null,
		...rebirthsOf(profile),
		seenBadges: seenBadgesOf(profile),
		// The website's ad slots (#953): the browser cannot tell (site-ads.ts).
		showAds: showsSiteAds({ ageBracket: ageBracketOf(user), plus }),
		// The launcher shows every time in this zone (#960); unset is null.
		timezone: profile?.settings?.timezone || null,
		timezoneAuto: profile?.settings?.timezoneFixed !== true,
		// Staff only (#484): `user.role` below is "user" while the gate is closed.
		...(gate
			? {
					twoStep: {
						enforceAt: gate.enforceAt?.toISOString() ?? null,
						role: gate.role,
						state: gate.state,
					},
				}
			: {}),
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
	.route("/avatar", avatarRoutes)
	.route("/notifications", notificationsRoutes)
	.route("/push-tokens", pushTokenRoutes)
	.route("/web-push", webPushRoutes)
	.route("/settings/notifications", notificationPrefsRoutes)
	.route("/settings/email", emailSettingsRoutes)
	.route("/email", emailUnsubscribeRoutes)
	.route("/email", emailHatRoutes)
	.route("/settings", settingsRoutes)
	.route("/player-settings", playerSettingsRoutes)
	.route("/launcher-packs", launcherPacksRoutes)
	.route("/settings", connectionsRoutes)
	.route("/seen-badges", seenBadgesRoutes)
	.route("/sessions", sessionsRoutes)
	.route("/two-step", twoStepRoutes)
	.route("/account", accountDataRoutes)
	.route("/referrals", referralsRoutes)
	.route("/search", searchRoutes)
	.route("/legacy", legacyLinkRoutes)
	.route("/flags", flagsRoutes)
	// The public Ban Board (#433) and a banned player's own appeal (#1474);
	// /bans/status is in home.
	.route("/bans", banBoardRoutes)
	.route("/bans", banAppealRoutes)
	.route("/", clientErrorRoutes)
	.route("/", homeRoutes);
