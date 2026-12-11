// Home dashboard + small site-wide endpoints: presence heartbeat
// (active_session.php), onboarding (setup.php), ban notice (banned.php),
// Markdown preview (preview_format.php) and the activity feed polling.

import { hasRole } from "@hype/auth";
import { verifyBanToken } from "@hype/auth/lib/ban-token";
import type { HomeResponse } from "@hype/contracts/core";
import type { mongoose } from "@hype/db";
import { ActivityModel, ProfileModel, UserModel } from "@hype/db";
import {
	cursorFilter,
	cursorPage,
	cursorQuerySchema,
} from "@hype/db/lib/pagination";
import { isSteamId64 } from "@hype/db/lib/steamid";
import { Hono } from "hono";
import { z } from "zod";
import { ENV } from "../../env.server";
import type { AppEnv } from "../../lib/http";
import {
	currentProfile,
	currentUser,
	HttpError,
	objectId,
	rateLimit,
	requireUser,
	validate,
} from "../../lib/http";
import { describe } from "../../lib/route-meta";
import { cleanText } from "../../lib/sanitize";
import { getActiveBan } from "../../services/core/bans";
import {
	findBirthdaysToday,
	isBirthdayToday,
} from "../../services/core/birthday";
import { toActivityDto } from "../../services/core/dto";
import { hiddenActivityFilter } from "../../services/core/flag-hidden";
import {
	renderMarkdownWithTokens,
	renderRichText,
} from "../../services/core/format";
import {
	acceptPresenceBeat,
	touchWebPresence,
	WEB_ONLINE_WINDOW_MS,
} from "../../services/core/presence";
import { toUserHits, USER_HIT_FIELDS } from "../../services/core/search";
import { isPlus } from "../../services/core/settings";
import { cached } from "../../services/stats/cache";
import { MAX_TEXT } from "../../services/support/constants";
import {
	createBanAppeal,
	latestBanAppeal,
} from "../../services/support/tickets";
import { homeTitles } from "../../services/titles/page";

const DAY = 86_400_000;
const NUMERIC_STATUS_RE = /^[0-9]+$/u;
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

/** "Online on the web": status Web (or any non-numeric presence) seen within 30 minutes. */
const onlineFilter = (now: Date) => ({
	lastSeenWebAt: { $gte: new Date(now.getTime() - WEB_ONLINE_WINDOW_MS) },
	status: { $nin: ["", null], $not: NUMERIC_STATUS_RE },
});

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
	return rows.map((r) =>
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

/** Community counters + online users (seven counts and a list per computation). */
async function homeCommunity() {
	const now = new Date();
	const since = (ms: number) => new Date(now.getTime() - ms);
	const [onlineCount, online, joined, seen, totalUsers, birthdays] =
		await Promise.all([
			ProfileModel.countDocuments(onlineFilter(now)),
			ProfileModel.find(onlineFilter(now))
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
			findBirthdaysToday<Parameters<typeof toUserHits>[0][number]>(
				USER_HIT_FIELDS,
				now
			),
		]);
	return {
		birthdays,
		joined,
		online: await toUserHits(online),
		onlineCount,
		seen,
		totalUsers,
	};
}

export const homeRoutes = new Hono<AppEnv>()
	/** GET /api/core/home → online users, community stats, latest activity, viewer extras. */
	.get("/home", async (c) => {
		const [
			{ birthdays, joined, online, onlineCount, seen, totalUsers },
			activities,
		] = await Promise.all([
			cached("core:home:community", HOME_STATS_TTL_MS, homeCommunity),
			hiddenActivityFilter().then((hidden) =>
				ActivityModel.find({ visibility: "public", ...hidden })
					.sort({ _id: -1 })
					.limit(10)
					.lean()
			),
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
						plus: isPlus(profile, user.role),
						staff: hasRole(user.role, "mod"),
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
			// A switched-off feature's rows (community challenges) stay stored.
			const hidden = await hiddenActivityFilter();
			if (after) {
				const rows = await ActivityModel.find({
					_id: { $gt: after },
					visibility: "public",
					...hidden,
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
				...hidden,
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
	/** POST /api/core/presence — web heartbeat (legacy active_session.php on every page load). */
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
			if (!acceptPresenceBeat(userId)) {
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
			const banned = proven
				? await UserModel.findOne({ steamId: proven }).select({ _id: 1 }).lean()
				: null;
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
	 * POST /api/core/bans/appeal { token, message } → { number, created } —
	 * sign-in-free ban appeal. A banned player can never hold a session, so the
	 * ban token (SteamID verified by Steam OpenID at the refused sign-in) is the
	 * credential; the appeal is an ordinary "Appeal a Ban" support ticket.
	 */
	.post(
		"/bans/appeal",
		describe({ status: 201 }),
		rateLimit({
			by: "ip",
			ipv6Prefix: 56,
			key: "core.ban-appeal",
			max: 5,
			windowMs: 10 * 60_000,
		}),
		validate(
			"json",
			z.object({
				message: z
					.string()
					.max(MAX_TEXT * 2)
					.transform((s) => cleanText(s.replace(/\r/gu, ""), MAX_TEXT))
					.pipe(
						z.string().min(20, "Tell us why the ban is wrong").max(MAX_TEXT)
					),
				token: z.string().max(128),
			})
		),
		async (c) => {
			const { message, token } = c.req.valid("json");
			const steamId = verifyBanToken(ENV.BETTER_AUTH_SECRET, token);
			if (!steamId) {
				throw new HttpError(
					401,
					"BAN_TOKEN_INVALID",
					"This link expired. Sign in with Steam again to see your ban."
				);
			}
			const [user, ban] = await Promise.all([
				UserModel.findOne({ steamId }).select({ _id: 1, name: 1 }).lean(),
				getActiveBan(steamId),
			]);
			if (!(user && ban)) {
				throw new HttpError(409, "NOT_BANNED", "This account is not banned");
			}
			const result = await createBanAppeal(
				{
					name: user.name,
					role: "user",
					steamId,
					userId: String(user._id),
				},
				message
			);
			return c.json(result, result.created ? 201 : 200);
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
