// Notification centre (legacy notifications.php, mark_read.php, read_notification.php).
import { MAX_SHOWN_IDS } from "@hype/contracts/push";
import { mongoose, NOTIFICATION_CATEGORIES, NotificationModel } from "@hype/db";
import {
	cursorFilter,
	cursorPage,
	cursorQuerySchema,
} from "@hype/db/lib/pagination";
import { Hono } from "hono";
import { z } from "zod";

import {
	type AppEnv,
	currentUser,
	objectId,
	requireUser,
	validate,
} from "../../lib/http";
import { describe } from "../../lib/route-meta";
import { toNotificationDto } from "../../services/core/dto";
import { newMentionSound } from "../../services/core/mention-sound";
import { loadNotificationRewards } from "../../services/core/notification-rewards";
import {
	linkFor,
	notificationActor,
	notificationViewQuery,
} from "../../services/core/notifications";
import {
	markNotifications,
	withSameRow,
} from "../../services/core/notifications-read";
import { loadProfileCards } from "../../services/core/user-cards";
import { launcherFeed, readOrGone } from "../../services/push/launcher-feed";
import { quoteLikedPosts } from "../../services/social/like-quotes";
import {
	launcherNotifications,
	mentionSoundResponse,
	notificationPage,
	notificationSummary,
	readStateResponse,
	updatedResponse,
} from "./schemas";

const YEAR_ONLY = /^\d{4}$/u;

const filterSchema = z
	.string()
	.regex(/^(?:recent|\d{4}|[a-z]+)$/u)
	.optional();

/** The page's view: category + year + unread + search, all optional and combinable. */
const viewSchema = z.object({
	category: z
		.string()
		.regex(/^[a-z]{1,20}$/u)
		.optional(),
	filter: filterSchema,
	q: z.string().trim().max(80).optional(),
	unread: z.enum(["0", "1"]).optional(),
	year: z.coerce.number().int().min(2000).max(2100).optional(),
});

/** `id,id,…`: at most MAX_SHOWN_IDS notification ids. */
const idListSchema = z
	.string()
	.regex(/^[a-f0-9]{24}(?:,[a-f0-9]{24})*$/u, "Not a list of ids")
	.max(MAX_SHOWN_IDS * 25)
	.optional();

const idsOf = (list: string | undefined): string[] => list?.split(",") ?? [];

type ViewInput = z.infer<typeof viewSchema>;

const toView = (v: ViewInput) => ({
	category: v.category,
	filter: v.filter,
	q: v.q,
	unread: v.unread === "1",
	year: v.year,
});

export const notificationsRoutes = new Hono<AppEnv>()
	/**
	 * GET /api/core/notifications?cursor=&limit=&sort=newest|oldest&unread=1
	 *   &category=&year=&q=&filter=recent|<year>|<category> (legacy)
	 * → CursorPage<CoreNotification> (`@hype/contracts/core`)
	 */
	.get(
		"/",
		describe({ response: notificationPage, summary: "Notification feed" }),
		requireUser,
		validate(
			"query",
			cursorQuerySchema
				.extend(viewSchema.shape)
				.extend({ sort: z.enum(["newest", "oldest"]).optional() })
		),
		async (c) => {
			const user = currentUser(c);
			const query = c.req.valid("query");
			const { cursor, limit } = query;
			const direction = query.sort === "oldest" ? 1 : -1;
			// By date, not by _id: rows imported from the old site carry new ids
			// with their original dates. Both filters may hold an $or (search,
			// cursor), so they are joined with $and.
			const docs = await NotificationModel.find({
				$and: [
					notificationViewQuery(user.id, toView(query)),
					cursorFilter(cursor, "createdAt", direction),
				],
			})
				.sort({ createdAt: direction, _id: direction })
				.limit(limit + 1)
				.lean();
			const steamId = (user.steamId as string | undefined) ?? null;
			const page = cursorPage(docs, limit, (d) => ({
				id: d._id,
				v: d.createdAt,
			}));
			// One batched profile read puts a face and a name on each sender.
			const [cards, quoted, rewards] = await Promise.all([
				loadProfileCards(page.items.map((n) => n.senderId)),
				quoteLikedPosts(page.items, user.id),
				loadNotificationRewards(page.items),
			]);
			return c.json({
				items: page.items.map((n) =>
					toNotificationDto(
						{ ...n, message: quoted.get(String(n._id)) ?? n.message },
						linkFor(n, steamId),
						notificationActor(n.senderId, cards),
						rewards.get(String(n._id))
					)
				),
				nextCursor: page.nextCursor,
			});
		}
	)
	/**
	 * GET /api/core/notifications/summary?category=&year=&q=&filter=
	 * → { unread, unviewed, total, categories, byCategory, years }.
	 * `byCategory` counts ignore the chosen category (so every tab shows its
	 * own count) but keep the year and search.
	 */
	.get(
		"/summary",
		describe({
			response: notificationSummary,
			summary: "Unread / unviewed / total counts for a view",
		}),
		requireUser,
		validate("query", viewSchema.omit({ unread: true })),
		async (c) => {
			const user = currentUser(c);
			const view = toView({ ...c.req.valid("query"), unread: "0" });
			const query = notificationViewQuery(user.id, view);
			const allCategories = notificationViewQuery(user.id, {
				...view,
				category: undefined,
				filter:
					view.filter && YEAR_ONLY.test(view.filter) ? view.filter : undefined,
			});
			const recipientId = new mongoose.Types.ObjectId(String(user.id));
			const [unread, unviewed, total, perCategory, perYear] = await Promise.all(
				[
					NotificationModel.countDocuments({ ...query, read: false }),
					NotificationModel.countDocuments({
						recipientId: user.id,
						viewed: false,
					}),
					NotificationModel.countDocuments(query),
					NotificationModel.aggregate<{
						_id: string;
						total: number;
						unread: number;
					}>([
						{ $match: { ...allCategories, recipientId } },
						{
							$group: {
								_id: "$category",
								total: { $sum: 1 },
								unread: { $sum: { $cond: ["$read", 0, 1] } },
							},
						},
					]),
					NotificationModel.aggregate<{ _id: number }>([
						{ $match: { recipientId } },
						{ $group: { _id: { $year: "$createdAt" } } },
						{ $sort: { _id: -1 } },
					]),
				]
			);
			const byCategory: Record<string, { total: number; unread: number }> = {};
			for (const row of perCategory) {
				byCategory[row._id ?? "system"] = {
					total: row.total,
					unread: row.unread,
				};
			}
			return c.json({
				byCategory,
				categories: NOTIFICATION_CATEGORIES,
				total,
				unread,
				unviewed,
				years: perYear.map((r) => r._id).filter((y) => Number.isFinite(y)),
			});
		}
	)
	/**
	 * GET /api/core/notifications/launcher?shown=<ids> → LauncherNotifications
	 * (`@hype/contracts/push`): what the launcher shows as Windows
	 * notifications, and which of its shown ones to close.
	 */
	.get(
		"/launcher",
		describe({
			response: launcherNotifications,
			summary: "New notifications for the launcher",
		}),
		requireUser,
		validate("query", z.object({ shown: idListSchema })),
		async (c) => {
			const user = currentUser(c);
			return c.json(
				await launcherFeed(
					{
						id: String(user.id),
						steamId: (user.steamId as string | undefined) ?? null,
					},
					idsOf(c.req.valid("query").shown)
				)
			);
		}
	)
	/**
	 * GET /api/core/notifications/mention-sound → { mention, sound }: the
	 * viewer's newest mention and what they hear for it (#2013).
	 */
	.get(
		"/mention-sound",
		describe({
			response: mentionSoundResponse,
			summary: "The sound of a new mention",
		}),
		requireUser,
		async (c) => c.json(await newMentionSound(String(currentUser(c).id)))
	)
	/** GET /api/core/notifications/read-state?ids=<ids> → { read }: those read or gone. */
	.get(
		"/read-state",
		describe({
			response: readStateResponse,
			summary: "Which of these notifications are read",
		}),
		requireUser,
		validate("query", z.object({ ids: idListSchema })),
		async (c) =>
			c.json({
				read: await readOrGone(
					String(currentUser(c).id),
					idsOf(c.req.valid("query").ids)
				),
			})
	)
	/** POST /api/core/notifications/viewed — opening the centre clears the bell badge (legacy viewed = 1). */
	.post(
		"/viewed",
		describe({ response: updatedResponse, summary: "Clear the bell badge" }),
		requireUser,
		async (c) => {
			const user = currentUser(c);
			const result = await NotificationModel.updateMany(
				{ recipientId: user.id, viewed: false },
				{ $set: { viewed: true } }
			);
			return c.json({ updated: result.modifiedCount });
		}
	)
	/**
	 * POST /api/core/notifications/read { ids: string[], read?: boolean, row?: boolean } | { all: true }
	 * Only the caller's own rows. `read: false` marks the given ids unread again.
	 * `row`: with them, the older likes that the bell shows in the same row.
	 */
	.post(
		"/read",
		describe({ response: updatedResponse, summary: "Mark notifications read" }),
		requireUser,
		validate(
			"json",
			z.union([
				z.object({
					ids: z.array(objectId).min(1).max(200),
					read: z.boolean().optional(),
					row: z.boolean().optional(),
				}),
				z.object({ all: z.literal(true) }),
			])
		),
		async (c) => {
			const user = currentUser(c);
			const body = c.req.valid("json");
			const userId = String(user.id);
			const reader = { sessionId: c.get("session")?.id ?? null, userId };
			if (!("ids" in body)) {
				return c.json({ updated: await markNotifications(reader, "all") });
			}
			const read = body.read !== false;
			const updated = await markNotifications(
				reader,
				read && body.row ? await withSameRow(userId, body.ids) : body.ids,
				read
			);
			return c.json({ updated });
		}
	);
