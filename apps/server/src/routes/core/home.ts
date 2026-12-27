// Home dashboard + small site-wide endpoints: presence heartbeat
// (active_session.php), onboarding (setup.php), ban notice (banned.php),
// Markdown preview (preview_format.php) and the activity feed polling.

import { hasRole } from "@hype/auth";
import { verifyBanToken } from "@hype/auth/lib/ban-token";
import type { HomeResponse } from "@hype/contracts/core";
import {
	ActivityModel,
	type mongoose,
	ProfileModel,
	UserModel,
} from "@hype/db";
import {
	cursorFilter,
	cursorPage,
	cursorQuerySchema,
} from "@hype/db/lib/pagination";
import { isSteamId64 } from "@hype/db/lib/steamid";
import { Hono } from "hono";
import { z } from "zod";
import { ENV } from "../../env.server";
import {
	type AppEnv,
	currentProfile,
	currentUser,
	objectId,
	rateLimit,
	requireUser,
	validate,
} from "../../lib/http";
import { isInGame } from "../../lib/in-game/session";
import { shownRole } from "../../lib/staff-buttons";
import { getActiveBan } from "../../services/core/bans";
import {
	findBirthdaysToday,
	isBirthdayToday,
} from "../../services/core/birthday";
import { toActivityDto } from "../../services/core/dto";
import {
	renderMarkdownWithTokens,
	renderRichText,
} from "../../services/core/format";
import {
	acceptPresenceBeat,
	touchWebPresence,
	webOnlineFilter,
} from "../../services/core/presence";
import { toUserHits, USER_HIT_FIELDS } from "../../services/core/search";
import { isPlus } from "../../services/core/settings";
import { shownActivities } from "../../services/social/shown-activities";
import { BRIEF_STALE_MS, cached } from "../../services/stats/cache";
import { latestBanAppeal } from "../../services/support/ban-appeals";
import { homeTitles } from "../../services/titles/page";

const DAY = 86_400_000;
/** load_home.php windows: 24 h, 7 d and one month (2,629,746 s). */
const WINDOWS = { day: DAY, month: 2_629_746_000, week: 7 * DAY } as const;

const windowCounts = (
	keys: (keyof typeof WINDOWS)[],
	values: number[]
): Record<keyof typeof WINDOWS, number> =>
	Object.fromEntries(keys.map((k, i) => [k, values[i] ?? 0])) as Record<
		keyof typeof WINDOWS,
		number
	>;

/** The rows the players in them share, each with its actor. */
async function withActors(
	rows: (Parameters<typeof toActivityDto>[0] & {
		actorId?: mongoose.Types.ObjectId | null;
	})[]
) {
	const ids = [
		...new Set(
			rows
				.map((r) => r.actorId)
				.filter(Boolean)
				.map(String)
		),
	];
	const actors = await ProfileModel.find({ userId: { $in: ids } })
		.select(USER_HIT_FIELDS)
		.lean();
	const byId = new Map(
		(await toUserHits(actors)).map((hit) => [hit.userId, hit])
	);
	const shown = await shownActivities(
		rows,
		(r) => byId.get(String(r.actorId))?.steamId
	);
	return shown.map((r) =>
		toActivityDto(r, r.actorId ? (byId.get(String(r.actorId)) ?? null) : null)
	);
}

/** Most birthday players the home card lists (the count covers the rest). */
const HOME_BIRTHDAYS_SHOWN = 12;

/** The first listed birthdays, with the viewer first when they are one of them. */
function shownBirthdays<T extends { userId?: unknown }>(
	all: T[],
	viewerId: unknown
): T[] {
	const key = viewerId ? String(viewerId) : "";
	const mine = key ? all.find((b) => String(b.userId) === key) : undefined;
	const rest = all.filter((b) => b !== mine);
	return (mine ? [mine, ...rest] : rest).slice(0, HOME_BIRTHDAYS_SHOWN);
}

/** Viewer-independent home counters and the online list are shared this long. */
export const HOME_STATS_TTL_MS = 30_000;

/**
 * Community counters + online users (seven counts and a list per computation).
 * A private profile counts, but the list does not name it.
 */
async function homeCommunity() {
	const now = new Date();
	const since = (ms: number) => new Date(now.getTime() - ms);
	const [onlineCount, online, joined, seen, totalUsers] = await Promise.all([
		ProfileModel.countDocuments(webOnlineFilter(now)),
		ProfileModel.find({
			...webOnlineFilter(now),
			"settings.privateProfile": { $ne: true },
		})
			.select(USER_HIT_FIELDS)
			.sort({ lastSeenWebAt: -1 })
			.limit(24)
			.lean(),
		Promise.all(
			Object.values(WINDOWS).map((ms) =>
				ProfileModel.countDocuments({ joinedAt: { $gte: since(ms) } })
			)
		),
		Promise.all(
			Object.values(WINDOWS).map((ms) =>
				ProfileModel.countDocuments({ lastSeenWebAt: { $gte: since(ms) } })
			)
		),
		ProfileModel.estimatedDocumentCount(),
	]);
	return {
		joined,
		online: await toUserHits(online),
		onlineCount,
		seen,
		totalUsers,
	};
}

/** Today's birthdays. Read apart from the counters: they leave out private profiles. */
const homeBirthdays = () =>
	findBirthdaysToday<Parameters<typeof toUserHits>[0][number]>(USER_HIT_FIELDS);

export const homeRoutes = new Hono<AppEnv>()
	/** GET /api/core/home → online users, community stats, latest activity, viewer extras. */
	.get("/home", async (c) => {
		const [
			{ joined, online, onlineCount, seen, totalUsers },
			birthdays,
			activities,
		] = await Promise.all([
			cached(
				"core:home:community",
				HOME_STATS_TTL_MS,
				homeCommunity,
				BRIEF_STALE_MS
			),
			// No stale time: a player who hides is gone from here as fast as before.
			cached("core:home:birthdays", HOME_STATS_TTL_MS, homeBirthdays),
			ActivityModel.find({ visibility: "public" })
				.sort({ _id: -1 })
				.limit(10)
				.lean(),
		]);
		const keys = Object.keys(WINDOWS) as (keyof typeof WINDOWS)[];
		const user = c.get("user");
		const profile = c.get("profile");
		const body: HomeResponse = {
			activities: await withActors(activities),
			birthdays: {
				count: birthdays.length,
				users: await toUserHits(shownBirthdays(birthdays, profile?.userId)),
			},
			online: { count: onlineCount, users: online },
			titles: await homeTitles(),
			stats: {
				newUsers: windowCounts(keys, joined),
				totalUsers,
				webUsers: windowCounts(keys, seen),
			},
			viewer: user
				? {
						// Their own day, even when they are not among the listed faces.
						birthday: isBirthdayToday(profile),
						needsSetup: profile ? !profile.settings?.setupCompleted : false,
						plus: isPlus(profile, shownRole(user.role)),
						staff: hasRole(shownRole(user.role), "mod"),
					}
				: null,
		};
		return c.json(body);
	})
	/**
	 * GET /api/core/activities?cursor=&limit= (older) or ?after=<id> (newer, for polling)
	 * → { items, nextCursor }
	 */
	.get(
		"/activities",
		validate("query", cursorQuerySchema.extend({ after: objectId.optional() })),
		async (c) => {
			const { cursor, limit, after } = c.req.valid("query");
			if (after) {
				const rows = await ActivityModel.find({
					_id: { $gt: after },
					visibility: "public",
				})
					.sort({ _id: 1 })
					.limit(limit)
					.lean();
				return c.json({
					items: await withActors(rows.reverse()),
					nextCursor: null,
				});
			}
			const rows = await ActivityModel.find({
				visibility: "public",
				...cursorFilter(cursor, "_id", -1),
			})
				.sort({ _id: -1 })
				.limit(limit + 1)
				.lean();
			const page = cursorPage(rows, limit, (d) => ({
				id: d._id,
				v: String(d._id),
			}));
			return c.json({
				items: await withActors(page.items),
				nextCursor: page.nextCursor,
			});
		}
	)
	/**
	 * POST /api/core/presence — web heartbeat (legacy active_session.php on every
	 * page load). The in-game browser sends it too, but a player in game is not
	 * "on the web", so that beat is not kept.
	 */
	.post(
		"/presence",
		requireUser,
		// Abuse guard only: duplicate beats (reloads, extra tabs) are answered
		// `{ skipped: true }` by the debounce below instead of tripping a 429.
		rateLimit({
			key: "core.presence",
			max: 60,
			store: "memory",
			windowMs: 60_000,
		}),
		async (c) => {
			const userId = currentUser(c).id;
			if (isInGame(c) || !acceptPresenceBeat(userId)) {
				return c.json({ ok: true, skipped: true });
			}
			await touchWebPresence(userId);
			return c.json({ ok: true });
		}
	)
	/** POST /api/core/setup/complete — onboarding seen (legacy setup.php sets returning = 1). */
	.post("/setup/complete", requireUser, async (c) => {
		const profile = currentProfile(c);
		await ProfileModel.updateOne(
			{ _id: profile._id },
			{ $set: { "settings.setupCompleted": true } }
		);
		return c.json({ ok: true });
	})
	/**
	 * GET /api/core/bans/status?steamId= → { banned, ban? }.
	 * The reason is only shown to the banned player themself or to staff
	 * (legacy exposed every ban to anyone via ?steamid).
	 */
	.get(
		"/bans/status",
		rateLimit({
			by: "ip",
			key: "core.ban-status",
			max: 30,
			store: "memory",
			windowMs: 60_000,
		}),
		validate(
			"query",
			z.object({
				steamId: z.string().refine(isSteamId64, "Invalid SteamID64").optional(),
				/** Ban token from a refused Steam sign-in (`/login?error=banned_user&ban=…`). */
				token: z.string().max(128).optional(),
			})
		),
		async (c) => {
			const user = c.get("user");
			const own = (user?.steamId as string | undefined) ?? null;
			const query = c.req.valid("query");
			const proven = verifyBanToken(ENV.BETTER_AUTH_SECRET, query.token);
			const steamId = proven ?? query.steamId ?? own;
			if (!steamId) {
				return c.json({ ban: null, banned: false });
			}
			const ban = await getActiveBan(steamId);
			if (!ban) {
				return c.json({ ban: null, banned: false });
			}
			const canSeeReason =
				steamId === own || steamId === proven || hasRole(user?.role, "mod");
			// The appeal so far, for the banned player themself (the ban token,
			// or their own session while the ban locks it out, #835).
			let banned: { _id?: unknown } | null = null;
			if (proven) {
				banned = await UserModel.findOne({ steamId: proven })
					.select({ _id: 1 })
					.lean();
			} else if (steamId === own && user) {
				banned = { _id: user.id };
			}
			return c.json({
				appeal: banned?._id ? await latestBanAppeal(String(banned._id)) : null,
				ban: {
					createdAt: ban.createdAt,
					expiresAt: ban.expiresAt,
					id: ban.legacyId === null ? ban.id : String(ban.legacyId),
					permanent: ban.permanent,
					reason: canSeeReason ? ban.reason : null,
				},
				banned: true,
			});
		}
	)
	/**
	 * POST /api/core/format/preview { content, flavor? } → { html } (sanitized;
	 * legacy preview_format.php). `flavor: "markdown"` previews the plain
	 * Markdown surfaces (posts, help, events, workshop) so packages need no
	 * preview endpoint of their own; default `rich` adds mentions/legacy tags.
	 */
	.post(
		"/format/preview",
		rateLimit({
			key: "core.format-preview",
			max: 60,
			store: "memory",
			windowMs: 60_000,
		}),
		validate(
			"json",
			z.object({
				content: z.string().max(20_000),
				flavor: z.enum(["rich", "markdown"]).default("rich"),
			})
		),
		async (c) => {
			const { content, flavor } = c.req.valid("json");
			const html =
				flavor === "markdown"
					? await renderMarkdownWithTokens(content.slice(0, 20_000))
					: await renderRichText(content);
			return c.json({ html });
		}
	);
