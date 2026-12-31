// The staff side of Updates (#1962): what the one form reads and writes. An
// update is written once; its switches say where it shows. The chat line, the
// Discord post and the news email go out by themselves when it is due
// (services/servers/news-chat.ts, ./discord.ts, ./email.ts).
import type { PageResult } from "@hype/contracts/pagination";
import type {
	StaffUpdateCounts,
	StaffUpdateList,
	StaffUpdateRow,
	StaffUpdateState,
	StaffUpdateStatus,
	StaffUpdateType,
} from "@hype/contracts/staff-updates";
import {
	UPDATE_BODY_FORMAT,
	type UpdateSourceKind,
	type UpdateType,
	updatePath,
} from "@hype/contracts/updates-limits";
import { mongoose, ProfileModel, UpdateEntryModel } from "@hype/db";
import { type PageParams, pageResult } from "@hype/db/lib/pagination";
import { escapeRegex } from "@hype/db/lib/text";

import { badRequest, conflict, HttpError, notFound } from "../../lib/errors";
import { inGameNow, webLink } from "./places";
import { freeSlug } from "./slug";

/** Blog posts, events and the Steam posts are edited where they come from. */
const STAFF_KINDS: UpdateSourceKind[] = [
	"titan",
	"in-game",
	"hype-patches",
	"github",
];
const STAFF_ROWS = { "source.kind": { $in: STAFF_KINDS } };

interface GameWindow {
	endsAt: Date;
	startsAt: Date;
	toldAt?: Date | null;
}

export interface StaffUpdateDoc {
	_id: mongoose.Types.ObjectId;
	body?: { text: string } | null;
	cover?: { url?: string | null } | null;
	createdBy?: mongoose.Types.ObjectId | null;
	date: Date;
	discordAt?: Date | null;
	emailAt?: Date | null;
	game?: GameWindow | null;
	hidden?: boolean | null;
	link?: string | null;
	shows?: {
		discord?: boolean | null;
		email?: boolean | null;
		launcher?: boolean | null;
		site?: boolean | null;
	} | null;
	slug: string;
	source: { kind: UpdateSourceKind };
	/** The last staff write; jobs leave it alone. Null: staff never changed it. */
	staffEditedAt?: Date | null;
	summary: string;
	title: string;
	type: UpdateType;
}

/** The body of the form, checked (routes/updates-admin.ts). */
export interface StaffUpdateWrite {
	body: string;
	cover: string;
	date: Date | null;
	discord: boolean;
	email: boolean;
	gameUntil: Date | null;
	hidden: boolean;
	launcher: boolean;
	link: string;
	site: boolean;
	summary: string;
	title: string;
	type?: StaffUpdateType;
	/** `staffEditedAt` when the form was opened; left out: nothing is checked. */
	version?: Date | null;
}

export const UPDATE_CHANGED = {
	code: "UPDATE_CHANGED",
	description: "Somebody else changed the update since it was opened",
	status: 409,
} as const;
export const UPDATE_NOT_IN_GAME = {
	code: "UPDATE_NOT_IN_GAME",
	description: "Only an update that shows in game can be taken out of it",
	status: 409,
} as const;
export const UPDATE_KEPT = {
	code: "CONFLICT",
	description: "Only an update written in this form can be deleted",
	status: 409,
} as const;

/* ---------------------------------- reading --------------------------------- */

function stateOf(
	doc: Pick<StaffUpdateDoc, "date" | "hidden">,
	now: Date
): StaffUpdateState {
	if (doc.hidden) {
		return "hidden";
	}
	return doc.date > now ? "scheduled" : "live";
}

const statusFilters = (
	now: Date
): Record<StaffUpdateStatus, Record<string, unknown>> => ({
	all: {},
	game: inGameNow(now),
	hidden: { hidden: true },
	scheduled: { date: { $gt: now }, hidden: { $ne: true } },
});

const searchFilter = (q: string | undefined): Record<string, unknown> => {
	if (!q) {
		return {};
	}
	const text = { $options: "i", $regex: escapeRegex(q) };
	return { $or: [{ title: text }, { summary: text }, { "body.text": text }] };
};

interface Creator {
	avatar: string;
	name: string;
	steamId: string;
}

async function creatorsOf(
	docs: readonly StaffUpdateDoc[]
): Promise<Map<string, Creator>> {
	const ids = [...new Set(docs.flatMap((d) => d.createdBy ?? []).map(String))];
	if (ids.length === 0) {
		return new Map();
	}
	const profiles = await ProfileModel.find({ userId: { $in: ids } })
		.select("userId avatar name steamId")
		.lean<(Partial<Creator> & { userId: unknown })[]>();
	return new Map(
		profiles.map((p) => [
			String(p.userId),
			{
				avatar: p.avatar ?? "",
				name: p.name ?? "",
				steamId: p.steamId ?? "",
			},
		])
	);
}

function toRow(
	doc: StaffUpdateDoc,
	creators: Map<string, Creator>,
	now: Date
): StaffUpdateRow {
	const creator = doc.createdBy ? String(doc.createdBy) : null;
	const made = creator ? creators.get(creator) : undefined;
	const until = doc.game?.endsAt;
	return {
		body: doc.body?.text ?? "",
		cover: doc.cover?.url ?? "",
		createdBy: creator
			? {
					avatar: made?.avatar ?? "",
					id: creator,
					name: made?.name || "Staff",
					steamId: made?.steamId ?? "",
				}
			: null,
		date: doc.date.toISOString(),
		discord: Boolean(doc.shows?.discord),
		discordAt: doc.discordAt ? doc.discordAt.toISOString() : null,
		email: Boolean(doc.shows?.email),
		emailAt: doc.emailAt ? doc.emailAt.toISOString() : null,
		gameUntil: until && until > now ? until.toISOString() : null,
		href: updatePath(doc.slug),
		id: String(doc._id),
		launcher: doc.shows?.launcher !== false,
		link: webLink(doc.link) ?? "",
		site: doc.shows?.site !== false,
		source: doc.source.kind,
		state: stateOf(doc, now),
		summary: doc.summary,
		title: doc.title,
		type: doc.type,
		version: doc.staffEditedAt?.toISOString() ?? null,
	};
}

export async function staffUpdateRow(
	doc: StaffUpdateDoc,
	now = new Date()
): Promise<StaffUpdateRow> {
	return toRow(doc, await creatorsOf([doc]), now);
}

/** One page: newest first; what is scheduled by what goes out first. */
export async function staffUpdates(
	{ q, status }: { q?: string; status: StaffUpdateStatus },
	page: PageParams,
	now = new Date()
): Promise<StaffUpdateList> {
	const filters = statusFilters(now);
	const search = { ...STAFF_ROWS, ...searchFilter(q) };
	const countOf = (which: StaffUpdateStatus) =>
		UpdateEntryModel.countDocuments({ ...search, ...filters[which] });
	const direction = status === "scheduled" ? 1 : -1;
	const [docs, all, game, scheduled, hidden] = await Promise.all([
		UpdateEntryModel.find({ ...search, ...filters[status] })
			.sort({ date: direction, _id: direction })
			.skip(page.skip)
			.limit(page.limit)
			.lean<StaffUpdateDoc[]>(),
		countOf("all"),
		countOf("game"),
		countOf("scheduled"),
		countOf("hidden"),
	]);
	const counts: StaffUpdateCounts = { all, game, hidden, scheduled };
	const creators = await creatorsOf(docs);
	const items: PageResult<StaffUpdateRow> = pageResult(
		docs.map((doc) => toRow(doc, creators, now)),
		counts[status],
		page
	);
	return { ...items, counts };
}

/* ---------------------------------- writing --------------------------------- */

const missing = () => notFound("Update not found");

const changed = () =>
	new HttpError(
		UPDATE_CHANGED.status,
		UPDATE_CHANGED.code,
		"Somebody changed this update while you had it open. Your text was not saved. Copy it, then open the update again."
	);

const findRow = (id: string) =>
	UpdateEntryModel.findOne({ ...STAFF_ROWS, _id: id }).lean<StaffUpdateDoc>();

/**
 * The time in game. It starts when the update goes out, and an edit keeps the
 * start of one that shows already. `toldAt` stays: the chat tells it once.
 */
function gameWindow(
	until: Date | null,
	date: Date,
	before: StaffUpdateDoc | null,
	now: Date
): GameWindow | null {
	const old = before?.game ?? null;
	const showing = Boolean(
		old && !before?.hidden && old.startsAt <= now && old.endsAt > now
	);
	if (!until) {
		if (!old || old.startsAt > now) {
			return null;
		}
		return old.endsAt > now ? { ...old, endsAt: now } : old;
	}
	const running = showing && old ? old.startsAt : now;
	const startsAt = date > now ? date : running;
	if (until <= startsAt || until <= now) {
		throw badRequest("It must show in game until a later time.", {
			field: "gameUntil",
		});
	}
	return { endsAt: until, startsAt, toldAt: old?.toldAt ?? null };
}

const fieldsOf = (input: StaffUpdateWrite) => ({
	body: input.body.trim()
		? { format: UPDATE_BODY_FORMAT, text: input.body }
		: null,
	cover: input.cover ? { alt: input.title, url: input.cover } : null,
	hidden: input.hidden,
	link: input.link || null,
	shows: {
		discord: input.discord,
		email: input.email,
		launcher: input.launcher,
		site: input.site,
	},
	summary: input.summary,
	title: input.title,
});

export async function createUpdate(
	input: StaffUpdateWrite,
	userId: string,
	now = new Date()
): Promise<StaffUpdateDoc> {
	const _id = new mongoose.Types.ObjectId();
	const date = input.date ?? now;
	const slug = await freeSlug(input.title, date);
	const created = await UpdateEntryModel.create({
		...fieldsOf(input),
		_id,
		createdBy: userId,
		date,
		game: gameWindow(input.gameUntil, date, null, now),
		slug,
		source: { id: String(_id), kind: "titan", url: updatePath(slug) },
		type: input.type ?? "update",
	});
	return created.toObject() as unknown as StaffUpdateDoc;
}

export interface StaffUpdateChange {
	after: StaffUpdateDoc;
	before: StaffUpdateDoc;
}

/** Is it still as the form read it? A form that sends no version is not checked. */
const asOpened = (
	doc: StaffUpdateDoc,
	version: StaffUpdateWrite["version"]
): boolean =>
	version === undefined || version?.getTime() === doc.staffEditedAt?.getTime();

/** Why an edit wrote nothing: it changed in between, or it is gone. */
async function notWritten(
	id: string,
	version: StaffUpdateWrite["version"]
): Promise<HttpError> {
	return version !== undefined && (await findRow(id)) ? changed() : missing();
}

/**
 * Write the whole form over an update; its address never changes. With a
 * `version` it saves only when no other staff write came since.
 */
export async function editUpdate(
	id: string,
	input: StaffUpdateWrite,
	now = new Date()
): Promise<StaffUpdateChange> {
	const before = await findRow(id);
	if (!before) {
		throw missing();
	}
	const { version } = input;
	if (!asOpened(before, version)) {
		throw changed();
	}
	const seen = before.staffEditedAt ?? null;
	const out = stateOf(before, now) === "live";
	const date = input.date ?? (out ? before.date : now);
	// The form does not show the command an old post holds, so it stays.
	const command = webLink(before.link) ? null : before.link;
	const after = await UpdateEntryModel.findOneAndUpdate(
		{
			...STAFF_ROWS,
			_id: id,
			// Null also finds a row that never had the field.
			...(version === undefined ? {} : { staffEditedAt: seen }),
		},
		{
			$set: {
				...fieldsOf(input),
				date,
				game: gameWindow(input.gameUntil, date, before, now),
				link: input.link || command || null,
				// Always later than the one it replaces, also within one millisecond.
				staffEditedAt: new Date(
					Math.max(now.getTime(), (seen?.getTime() ?? 0) + 1)
				),
				...(input.type ? { type: input.type } : {}),
			},
		},
		{ returnDocument: "after", runValidators: true }
	).lean<StaffUpdateDoc>();
	if (!after) {
		throw await notWritten(id, version);
	}
	return { after, before };
}

/** Take it out of the games now; it stays on the site. */
export async function endInGame(
	id: string,
	now = new Date()
): Promise<StaffUpdateChange> {
	const before = await findRow(id);
	if (!before) {
		throw missing();
	}
	// Guarded on the time it shows, so two staff ending it at once agree.
	const after = await UpdateEntryModel.findOneAndUpdate(
		{ ...STAFF_ROWS, _id: id, ...inGameNow(now) },
		{ $set: { "game.endsAt": now, staffEditedAt: now } },
		{ returnDocument: "after" }
	).lean<StaffUpdateDoc>();
	if (!after) {
		throw new HttpError(
			UPDATE_NOT_IN_GAME.status,
			UPDATE_NOT_IN_GAME.code,
			"This update does not show in game right now."
		);
	}
	return { after, before };
}

/** Take it down everywhere. The form puts it back. */
export async function hideUpdate(
	id: string,
	now = new Date()
): Promise<StaffUpdateDoc> {
	const doc = await UpdateEntryModel.findOneAndUpdate(
		{ ...STAFF_ROWS, _id: id },
		{ $set: { hidden: true, staffEditedAt: now } },
		{ returnDocument: "after" }
	).lean<StaffUpdateDoc>();
	if (!doc) {
		throw missing();
	}
	return doc;
}

/** Only one written in the form: an imported one would come back. */
export async function deleteUpdate(id: string): Promise<StaffUpdateDoc> {
	const doc = await UpdateEntryModel.findOneAndDelete({
		_id: id,
		"source.kind": "titan",
	}).lean<StaffUpdateDoc>();
	if (doc) {
		return doc;
	}
	if (await findRow(id)) {
		throw conflict("This update came from somewhere else. Hide it instead.");
	}
	throw missing();
}
