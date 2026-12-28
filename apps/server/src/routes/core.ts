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
import { avatarDueOf } from "../services/core/avatar-choice";
import { toMeProfileDto } from "../services/core/dto";
import { contributorMarksByUserId } from "../services/core/player-marks";
import { seenBadgesOf } from "../services/core/seen-badges";
import { isPlus } from "../services/core/settings";
import { rebirthsOf, shownLevel } from "../services/core/shown-level";
import { showsSiteAds } from "../services/core/site-ads";
import { savedStaffAccess } from "../services/core/staff-access";
import { ownFlairRefOf } from "../services/flair/ref";
import { activeDoubleXp } from "../services/game/economy/double-xp";
import { newCopyCount } from "../services/inventory/new-copies";
import { withoutDownServer } from "../services/social/down-server";
import { playingOf } from "../services/social/playing";
import { activeWelcomeBoost } from "../services/welcome-boost/active";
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
import { helpersRoutes } from "./core/helpers";
import { homeRoutes } from "./core/home";
import { launcherPacksRoutes } from "./core/launcher-packs";
import { legacyLinkRoutes } from "./core/legacy-links";
import { myGameRoutes } from "./core/my-game";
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
		doubleXp,
		newItems,
		playing,
		staffAccess,
		unreadNotifications,
		unviewedNotifications,
		welcomeBoost,
	] = await Promise.all([
		requestBanLockout(c),
		contributorMarksByUserId([user.id]),
		activeDoubleXp(user.id),
		// The count on the Inventory row (#226).
		newCopyCount(user.id),
		// The launcher's "Playing on" line (#758): the game session's status.
		profile ? withoutDownServer(profile).then(playingOf) : null,
		// Players never see it: the menus of the staff console need it (#498).
		gate ? savedStaffAccess() : null,
		NotificationModel.countDocuments({ read: false, recipientId: user.id }),
		NotificationModel.countDocuments({
			recipientId: user.id,
			viewed: false,
		}),
		activeWelcomeBoost(user.id),
	]);
	const avatarDue = avatarDueOf(profile);
	return {
		age: ageStatusOf(user),
		// Their browser draws the avatar again (#1969).
		...(avatarDue ? { avatarDue } : {}),
		balances: balancesOf(profile),
		// The ban screen in place of every page (#835, lib/ban-gate.ts).
		ban,
		// The diamond beside the player's own name in the menus (#766).
		contributor: contributors.get(user.id) ?? null,
		// The Double XP cheat code, beside the welcome boost (#264).
		...(doubleXp ? { doubleXp: { until: doubleXp.until.toISOString() } } : {}),
		// The account button wears what the player's posts wear (#1604), and the
		// website wears their site theme (#1784).
		flair: ownFlairRefOf(profile),
		// The web shell offers "Continue with Steam" where it is needed (#1561).
		...(isInGame(c) ? { inGame: true } : {}),
		// The website's language (#223); null follows the browser.
		language: profile?.settings?.language || null,
		level,
		levelProgress: progress,
		newItems,
		playing,
		plus,
		profile: profile ? toMeProfileDto(profile) : null,
		...rebirthsOf(profile),
		seenBadges: seenBadgesOf(profile),
		// The website's ad slots (#953): the browser cannot tell (site-ads.ts).
		showAds: showsSiteAds({ ageBracket: ageBracketOf(user), plus }),
		...(staffAccess && Object.keys(staffAccess).length > 0
			? { staffAccess }
			: {}),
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
		// Extra XP for a new or returning player (#1716), on the wallet's XP card.
		...(welcomeBoost
			? {
					welcomeBoost: {
						creditPct: welcomeBoost.creditPct,
						creditsLocked: welcomeBoost.creditsLocked,
						kind: welcomeBoost.kind,
						pct: welcomeBoost.pct,
						until: welcomeBoost.until.toISOString(),
					},
				}
			: {}),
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
	.route("/me/game", myGameRoutes)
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
	.route("/helpers", helpersRoutes)
	.route("/search", searchRoutes)
	.route("/legacy", legacyLinkRoutes)
	.route("/flags", flagsRoutes)
	// The public Ban Board (#433) and a banned player's own appeal (#1474);
	// /bans/status is in home.
	.route("/bans", banBoardRoutes)
	.route("/bans", banAppealRoutes)
	.route("/", clientErrorRoutes)
	.route("/", homeRoutes);
