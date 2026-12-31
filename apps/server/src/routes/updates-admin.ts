// The staff side of Updates (#1962), mounted at /api/updates/admin (./updates.ts):
// one list and one form for what the site, the games, the launcher and Discord
// show. Mods and up; every change leaves a specific row in the staff log.
//   GET    /                 ?status=all|game|scheduled|hidden&q=&page=&limit=
//   POST   /                 write an update
//   PUT    /:id              the whole form over an update; 409 when `version` is old
//   POST   /:id/end          take it out of the games now
//   POST   /:id/hide         take it down everywhere
//   DELETE /:id              only one written in the form
import { isoDateTimeSchema } from "@hype/contracts/dates";
import {
	STAFF_UPDATE_BODY_MAX,
	STAFF_UPDATE_LINK_MAX,
	STAFF_UPDATE_STATES,
	STAFF_UPDATE_STATUSES,
	STAFF_UPDATE_TITLE_MAX,
	STAFF_UPDATE_TYPES,
	type StaffUpdateList,
	type StaffUpdateRow,
} from "@hype/contracts/staff-updates";
import {
	UPDATE_SUMMARY_MAX,
	updateSourceKindSchema,
	updateTypeSchema,
} from "@hype/contracts/updates";
import { pageQuerySchema, parsePage } from "@hype/db/lib/pagination";
import { Hono } from "hono";
import { z } from "zod";

import {
	type AppEnv,
	currentUser,
	objectId,
	requireAccess,
	validate,
} from "../lib/http";
import { idempotent } from "../lib/idempotency";
import { describe } from "../lib/route-meta";
import { cleanText } from "../lib/sanitize";
import { staffActorOf } from "../lib/staff-audit";
import { logStaffAction } from "../services/admin/logs";
import {
	createUpdate,
	deleteUpdate,
	editUpdate,
	endInGame,
	hideUpdate,
	type StaffUpdateDoc,
	staffUpdateRow,
	staffUpdates,
	UPDATE_CHANGED,
	UPDATE_KEPT,
	UPDATE_NOT_IN_GAME,
} from "../services/updates/staff";

const SPACES_RE = /\s+/g;
/** A site path or an https picture. */
const COVER_RE = /^(https:\/\/|\/(?!\/))\S+$/;

const idParam = z.object({ id: objectId });

/** One line of plain text. */
const line = (max: number, empty: string) =>
	z
		.string()
		.max(max)
		.transform((s) => cleanText(s.replace(SPACES_RE, " "), max))
		.pipe(z.string().min(1, empty));

const inputSchema = z.object({
	body: z
		.string()
		.max(STAFF_UPDATE_BODY_MAX)
		.transform((s) => cleanText(s, STAFF_UPDATE_BODY_MAX))
		.default(""),
	cover: z
		.union([
			z.string().trim().max(STAFF_UPDATE_LINK_MAX).regex(COVER_RE),
			z.literal(""),
		])
		.default(""),
	/** When it goes out; null: now. An update that is out keeps its date. */
	date: isoDateTimeSchema.nullable().default(null),
	discord: z.boolean().default(false),
	/** Mail it to the players who turned news mail on. */
	email: z.boolean().default(false),
	/** Show it in game until then; null: not in game. */
	gameUntil: isoDateTimeSchema.nullable().default(null),
	hidden: z.boolean().default(false),
	launcher: z.boolean().default(true),
	link: z
		.union([
			z.url({ protocol: /^https?$/ }).max(STAFF_UPDATE_LINK_MAX),
			z.literal(""),
		])
		.default(""),
	site: z.boolean().default(true),
	summary: line(UPDATE_SUMMARY_MAX, "A one-line summary is required"),
	title: line(STAFF_UPDATE_TITLE_MAX, "Title is required"),
	/** Left out: the label stays as it is. */
	type: z.enum(STAFF_UPDATE_TYPES).optional(),
});
const editSchema = inputSchema.extend({
	/** `version` of the row the form was opened with; left out: no check. */
	version: isoDateTimeSchema.nullable().optional(),
});

const count = z.number().int();
const rowSchema = z.object({
	body: z.string(),
	cover: z.string(),
	createdBy: z
		.object({
			avatar: z.string(),
			id: z.string(),
			name: z.string(),
			steamId: z.string(),
		})
		.nullable(),
	date: z.string(),
	discord: z.boolean(),
	discordAt: z.string().nullable(),
	email: z.boolean(),
	emailAt: z.string().nullable(),
	gameUntil: z.string().nullable(),
	href: z.string(),
	id: z.string(),
	launcher: z.boolean(),
	link: z.string(),
	site: z.boolean(),
	source: updateSourceKindSchema,
	state: z.enum(STAFF_UPDATE_STATES),
	summary: z.string(),
	title: z.string(),
	type: updateTypeSchema,
	version: z.string().nullable(),
});
const listResponse = z.object({
	counts: z.object({
		all: count,
		game: count,
		hidden: count,
		scheduled: count,
	}),
	items: z.array(rowSchema),
	limit: count,
	page: count,
	pages: count,
	total: count,
});

const listQuery = pageQuerySchema.extend({
	/** Title, summary or text search (literal, case-insensitive). */
	q: z.string().trim().max(120).optional(),
	status: z.enum(STAFF_UPDATE_STATUSES).default("all"),
});

/* -------------------------------- staff log ------------------------------- */

const label = (doc: Pick<StaffUpdateDoc, "_id" | "title">) =>
	`update "${doc.title}" (${String(doc._id)})`;

/** "site, launcher, in game until 2026-12-31T00:00:00.000Z" */
function places(row: StaffUpdateRow): string {
	if (row.state === "hidden") {
		return "hidden";
	}
	const shown = [
		row.site ? "site" : "",
		row.launcher ? "launcher" : "",
		row.discord ? "Discord" : "",
		row.email ? "news email" : "",
		row.gameUntil ? `in game until ${row.gameUntil}` : "",
	].filter(Boolean);
	return shown.join(", ") || "nowhere";
}

/** What an edit changed: `title: "A" -> "B"; shows: … -> …`. */
function changes(before: StaffUpdateRow, after: StaffUpdateRow): string {
	const out: string[] = [];
	if (before.title !== after.title) {
		out.push(`title: "${before.title}" -> "${after.title}"`);
	}
	if (before.summary !== after.summary) {
		out.push("summary changed");
	}
	if (before.body !== after.body) {
		out.push("text changed");
	}
	if (before.cover !== after.cover) {
		out.push("picture changed");
	}
	if (before.type !== after.type) {
		out.push(`label: ${before.type} -> ${after.type}`);
	}
	if (before.link !== after.link) {
		out.push(`link: ${before.link || "none"} -> ${after.link || "none"}`);
	}
	if (before.date !== after.date) {
		out.push(`date: ${before.date} -> ${after.date}`);
	}
	if (places(before) !== places(after)) {
		out.push(`shows: ${places(before)} -> ${places(after)}`);
	}
	return out.length > 0 ? out.join("; ") : "nothing changed";
}

/* --------------------------------- routes --------------------------------- */

export const updatesAdminRoutes = new Hono<AppEnv>()
	.get(
		"/",
		describe({
			description:
				"Everything staff can edit: updates written here, old in-game news and patch notes, and GitHub releases. `game`: what the games show now. `counts` follow the search.",
			response: listResponse,
			summary: "Updates for staff, with counts per status",
		}),
		requireAccess("updates"),
		validate("query", listQuery),
		async (c) => {
			const { q, status, ...paging } = c.req.valid("query");
			const list: StaffUpdateList = await staffUpdates(
				{ q, status },
				parsePage(paging)
			);
			return c.json(list);
		}
	)
	.post(
		"/",
		describe({
			description:
				"One post for every place. The games tell it in chat, and Discord and the news email get it by themselves when its date comes.",
			response: rowSchema,
			status: 201,
			summary: "Write an update",
		}),
		requireAccess("updates"),
		idempotent(),
		validate("json", inputSchema),
		async (c) => {
			const doc = await createUpdate(c.req.valid("json"), currentUser(c).id);
			const row = await staffUpdateRow(doc);
			await logStaffAction(
				staffActorOf(c),
				`created ${label(doc)} (${row.date}; ${places(row)})`
			);
			return c.json(row, 201);
		}
	)
	.put(
		"/:id",
		describe({
			errors: [UPDATE_CHANGED],
			response: rowSchema,
			summary: "Edit an update",
		}),
		requireAccess("updates"),
		idempotent(),
		validate("param", idParam),
		validate("json", editSchema),
		async (c) => {
			const now = new Date();
			const { after, before } = await editUpdate(
				c.req.valid("param").id,
				c.req.valid("json"),
				now
			);
			const [was, row] = await Promise.all([
				staffUpdateRow(before, now),
				staffUpdateRow(after, now),
			]);
			await logStaffAction(
				staffActorOf(c),
				`edited ${label(before)} (${changes(was, row)})`
			);
			return c.json(row);
		}
	)
	.post(
		"/:id/end",
		describe({
			errors: [UPDATE_NOT_IN_GAME],
			response: rowSchema,
			summary: "Take an update out of the games now",
		}),
		requireAccess("updates"),
		idempotent(),
		validate("param", idParam),
		async (c) => {
			const now = new Date();
			const { after, before } = await endInGame(c.req.valid("param").id, now);
			await logStaffAction(
				staffActorOf(c),
				`took ${label(after)} out of the game (until ${before.game?.endsAt.toISOString()} -> ${now.toISOString()})`
			);
			return c.json(await staffUpdateRow(after, now));
		}
	)
	.post(
		"/:id/hide",
		describe({ response: rowSchema, summary: "Hide an update everywhere" }),
		requireAccess("updates"),
		idempotent(),
		validate("param", idParam),
		async (c) => {
			const doc = await hideUpdate(c.req.valid("param").id);
			await logStaffAction(staffActorOf(c), `hid ${label(doc)}`);
			return c.json(await staffUpdateRow(doc));
		}
	)
	.delete(
		"/:id",
		describe({
			errors: [UPDATE_KEPT],
			response: z.object({ ok: z.literal(true) }),
			summary: "Delete an update written here",
		}),
		requireAccess("updates"),
		idempotent(),
		validate("param", idParam),
		async (c) => {
			const doc = await deleteUpdate(c.req.valid("param").id);
			await logStaffAction(staffActorOf(c), `deleted ${label(doc)}`);
			return c.json({ ok: true as const });
		}
	);
