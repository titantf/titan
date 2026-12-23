// Registers everything the foundation owns: session/settings/counters/debug
// event handlers and the `profile` + `settings` snapshot sections. The `api`
// and `time` bootstrap blocks are built by ./bootstrap.ts itself.
import { isMinor } from "@hype/contracts/age";
import { GamePlayerStateModel, UserModel } from "@hype/db";
import {
	debugEcho,
	ProfileSectionSchema,
	UNIX_SECONDS_MAX,
} from "@hype/game-contract";
import { isPlusActive } from "../../core/badges";
import { isBirthdayToday } from "../../core/birthday";
import { gameAdminBadgeOf, gameTitleOf } from "../../titles/game-tag";

import { contributorLevelOf, gameRoleBadges } from "./chat-icons";
import { registerCounters } from "./counters";
import { profileLevelBody } from "./profile-level";
import {
	registerCounterPrefix,
	registerEvent,
	registerRevWatch,
	registerSnapshotSection,
} from "./registry";
import { registerSessions } from "./session";
import { registerSettings } from "./settings";
import { gameZone } from "./zone";

/**
 * Unix seconds; null for "never": past the contract's `UnixSeconds` range,
 * like the lifetime Titan+ sentinel (`PLUS_LIFETIME`, year 9999), which the
 * plugin reads as lifetime.
 */
function unix(d: Date | null | undefined): number | null {
	if (!d) {
		return null;
	}
	const s = Math.floor(d.getTime() / 1000);
	return s > UNIX_SECONDS_MAX ? null : s;
}

let registered = false;

export function registerFoundation(): void {
	if (registered) {
		return;
	}
	registered = true;
	registerSessions();
	registerSettings();
	registerCounters();

	registerEvent(debugEcho, (ctx, payload) => {
		// Only `dev` servers have the `debug` capability (§9.2); double-check.
		if (ctx.server.trust !== "dev") {
			ctx.reject("FORBIDDEN_TYPE");
		}
		return Promise.resolve({ data: payload.data, n: payload.n });
	});

	// `debug:*` self-test counters: summed on dev servers, ignored elsewhere.
	registerCounterPrefix("debug", async (ctx, entries) => {
		if (ctx.server.trust !== "dev") {
			return { ignored: entries.map((e) => e.key) };
		}
		const inc: Record<string, number> = {};
		for (const e of entries) {
			inc[`debugCounters.${e.parts.join("_") || "default"}`] = e.delta;
		}
		await GamePlayerStateModel.updateOne(
			{ steamId: ctx.steamId as string },
			{ $inc: inc, $setOnInsert: { steamId: ctx.steamId } },
			{ session: ctx.session, upsert: true }
		);
		return {};
	});

	registerSnapshotSection("profile", {
		load: async ({ profile, steamId }) => {
			if (!profile) {
				return null;
			}
			const [user, adminBadge, title, contributorLevel] = await Promise.all([
				UserModel.findById(profile.userId)
					.select("role ageBracket")
					.lean<{ ageBracket?: string | null; role?: string }>(),
				gameAdminBadgeOf(profile.userId),
				gameTitleOf(profile.userId),
				contributorLevelOf(profile.userId),
			]);
			const plusUntil = profile.plusUntil ?? null;
			const plusActive = isPlusActive(plusUntil);
			return ProfileSectionSchema.parse({
				...profileLevelBody(profile),
				...gameRoleBadges({
					adminBadge,
					choices: profile.settings,
					contributorLevel,
					plus: plusActive,
					role: user?.role,
				}),
				birthday: isBirthdayToday(profile),
				contributor: contributorLevel > 0,
				country: profile.country ?? "",
				description: profile.statusText ?? "",
				joinedAt: unix(profile.joinedAt),
				name: profile.name ?? "",
				plus: {
					active: plusActive,
					expiresAt: unix(plusUntil),
				},
				showAds: !(plusActive || isMinor(user?.ageBracket)),
				siteRole: user?.role ?? "user",
				steamId,
				title,
				userId: String(profile.userId),
				username: profile.username ?? "",
				zone: gameZone(profile.settings?.timezone),
			});
		},
	});
	// Saving or removing a birthday, or a new time zone, on the website moves
	// `profile.birthday`; the clock moving it is ./birthday-revs.ts. A rebirth
	// is done on the website too: the level drops and the R mark changes. A new
	// display name or handle changes who an in-game @mention finds. Hiding an
	// admin or contributor level, going undercover (#1242) or turning Role
	// Icons off (#1342) changes the chat icons and the admin badge. Getting
	// Titan+ turns `showAds` off.
	registerRevWatch({
		collection: "profiles",
		fields: [
			"birthday",
			"name",
			"plusUntil",
			"rebirth",
			"settings.hideAdminLevel",
			"settings.hideContributorLevel",
			"settings.hideRoleIcons",
			"settings.timezone",
			"settings.undercover",
			"username",
		],
		keyOf: (doc) =>
			typeof doc.steamId === "string" ? { steamId: doc.steamId } : null,
		sections: ["profile"],
	});
	// An age answer, on the website or in game, moves `profile.showAds`.
	registerRevWatch({
		collection: "user",
		fields: ["ageBracket"],
		keyOf: (doc) => ({
			steamId: typeof doc.steamId === "string" ? doc.steamId : undefined,
			userId: String(doc._id),
		}),
		sections: ["profile"],
	});
}
