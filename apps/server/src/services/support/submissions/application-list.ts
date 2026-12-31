// Staff list and detail of staff applications (/admin/applications, #1363):
// moderator, admin, Hero and card designer applications with their own
// filters (role, status, applicant, date, eligibility), newest first in
// cursor pages, each with the applicant's eligibility (#500) and answers.
// The conversation of each is a record of its own (../cases.ts, #1629), out of
// the Support tickets queues.
import { hasRole } from "@hype/auth";
import {
	APPLICATION_DATE_DAYS,
	APPLICATION_STATUSES,
	type ApplicationDateFilter,
	type ApplicationDetail,
	type ApplicationEligibilityFilter,
	type ApplicationRoleFilter,
	type ApplicationRow,
	type ApplicationSection,
	type ApplicationStatus,
	type ApplicationStatusFilter,
} from "@hype/contracts/admin-applications";
import {
	isStaffPosition,
	type StaffPosition,
} from "@hype/contracts/staff-applications";
import { StaffApplicationModel, TICKET_STATUS, UserModel } from "@hype/db";
import { cursorFilter, encodeCursor } from "@hype/db/lib/pagination";

import { searchWords } from "../../core/list-search";
import { peopleOfRows } from "../../core/list-search-rows";
import { type CaseSummary, caseIdOfNumber, casesById } from "../cases";
import { ticketText } from "../content";
import { supportNotFound } from "../errors";
import type { ObjectIdType } from "../mongo";
import { loadPeople, personOrUnknown } from "../people";
import {
	type ApplicantFacts,
	applicantEligibility,
	loadApplicantFacts,
	NO_FACTS,
} from "./application-eligibility";

type Filter = Record<string, unknown>;

export interface ApplicationListQuery {
	/** Name or SteamID of the applicant. */
	applicant?: string;
	cursor?: string;
	date: ApplicationDateFilter;
	eligibility: ApplicationEligibilityFilter;
	limit: number;
	role: ApplicationRoleFilter;
	status: ApplicationStatusFilter;
}

export interface ApplicationDoc {
	_id: ObjectIdType;
	acceptedAt?: Date | null;
	acceptedBy?: ObjectIdType | null;
	addedBy?: ObjectIdType | null;
	createdAt?: Date | null;
	decidedAt?: Date | null;
	listed?: boolean | null;
	pitch?: string | null;
	position?: string | null;
	status?: string | null;
	steamId?: string | null;
	supportClosesAt?: Date | null;
	supporters?: number | null;
	ticketId: ObjectIdType;
	type?: string | null;
	userId: ObjectIdType;
}

/** Rows written before positions existed are moderator applications. */
export const positionOf = (doc: Pick<ApplicationDoc, "position">) =>
	isStaffPosition(doc.position) ? doc.position : "moderator";

const isStatus = (s: unknown): s is ApplicationStatus =>
	APPLICATION_STATUSES.includes(s as ApplicationStatus);

/**
 * Staff's decision when they set one. Otherwise from the conversation: open is
 * new, answered is reviewing; once closed, a moderator or admin application
 * reads as accepted when the applicant holds that role now, every other one
 * as rejected (a card designer's accept action records acceptedAt).
 */
export function applicationStatus(
	doc: Pick<ApplicationDoc, "acceptedAt" | "position" | "status">,
	ticketStatus: number | null,
	role: string
): ApplicationStatus {
	if (isStatus(doc.status)) {
		return doc.status;
	}
	if (doc.acceptedAt) {
		return "accepted";
	}
	if (ticketStatus === null || ticketStatus === TICKET_STATUS.open) {
		return "new";
	}
	if (ticketStatus !== TICKET_STATUS.closed) {
		return "reviewing";
	}
	const position = positionOf(doc);
	if (position === "moderator" || position === "admin") {
		return hasRole(role, position === "admin" ? "admin" : "mod")
			? "accepted"
			: "rejected";
	}
	return "rejected";
}

const INLINE = /^\*\*([^*\n]+)\*\*: ?([\s\S]*)$/;
const BLOCK = /^\*\*([^*\n]+)\*\*$/;
const HEADING = /^#{1,6} +(.+)(\n|$)/;
const CRLF = /\r\n/g;
const RULE = /\n+---\n+/;
const PARAGRAPHS = /\n{2,}/;

/** The answers in one section's text. */
function sectionAnswers(body: string): ApplicationSection["answers"] {
	const answers: ApplicationSection["answers"] = [];
	let open: { label: string; value: string } | null = null;
	for (const paragraph of body.split(PARAGRAPHS)) {
		const p = paragraph.trim();
		if (!p) {
			continue;
		}
		const block = BLOCK.exec(p);
		const inline = block ? null : INLINE.exec(p);
		if (block?.[1]) {
			open = { label: block[1], value: "" };
			answers.push(open);
		} else if (inline?.[1]) {
			answers.push({ label: inline[1], value: (inline[2] ?? "").trim() });
			open = null;
		} else if (open) {
			open.value = open.value ? `${open.value}\n\n${p}` : p;
		} else {
			answers.push({ label: "", value: p });
		}
	}
	return answers;
}

/**
 * The answers of an application's first message, by form section: the
 * layout of ./applications.ts `staffApplicationMarkdown` ("#### Section",
 * "**Label**: value" or "**Label**" then the text, sections split by "---").
 * The public pitch is left out (the detail has it). Text in no known layout
 * (older applications) comes back as answers without a label.
 */
export function parseApplicationAnswers(message: string): ApplicationSection[] {
	const text = message.replace(CRLF, "\n").trim();
	const sections: ApplicationSection[] = [];
	for (const chunk of text.split(RULE)) {
		const part = chunk.trim();
		const heading = HEADING.exec(part);
		const title = heading?.[1]?.trim() ?? "";
		if (title === "Public pitch") {
			continue;
		}
		const answers = sectionAnswers(
			heading ? part.slice(heading[0].length) : part
		);
		if (answers.length > 0) {
			sections.push({ answers, title });
		}
	}
	return sections;
}

/**
 * Mongo filter of the list's own filters that Mongo can answer: role and
 * date. The applicant is a lookup of players; status and eligibility are
 * read per row (see `listApplications`). Pure, so the rules are tested alone.
 */
export function applicationFilter(
	query: Pick<ApplicationListQuery, "date" | "role">,
	now: Date = new Date()
): Filter {
	const and: Filter[] = [];
	if (query.role === "moderator") {
		and.push({ position: { $in: ["moderator", null] } });
	} else if (query.role !== "all") {
		and.push({ position: query.role });
	}
	if (query.date !== "all") {
		const days = APPLICATION_DATE_DAYS[query.date];
		and.push({
			createdAt: { $gte: new Date(now.getTime() - days * 86_400_000) },
		});
	}
	if (and.length === 0) {
		return {};
	}
	return and.length === 1 ? (and[0] as Filter) : { $and: and };
}

async function namesOf(ids: (ObjectIdType | null | undefined)[]) {
	const wanted = [...new Set(ids.filter(Boolean).map(String))];
	if (wanted.length === 0) {
		return new Map<string, string>();
	}
	const users = await UserModel.find({ _id: { $in: wanted } }, { name: 1 })
		.lean<{ _id: ObjectIdType; name?: string }[]>()
		.exec();
	return new Map(users.map((u) => [String(u._id), u.name ?? "Unknown"]));
}

export function staffRef(
	id: ObjectIdType | null | undefined,
	names: Map<string, string>
): { id: string; name: string } | null {
	if (!id) {
		return null;
	}
	return { id: String(id), name: names.get(String(id)) ?? "Unknown" };
}

/** Rows of application docs: applicant card, status, eligibility, number. */
export async function toRows(
	docs: ApplicationDoc[],
	withMessage = false
): Promise<{ rows: ApplicationRow[]; tickets: Map<string, CaseSummary> }> {
	const [people, facts, tickets] = await Promise.all([
		loadPeople(docs.map((d) => d.userId)),
		loadApplicantFacts(docs),
		casesById(
			docs.map((d) => d.ticketId),
			{ message: withMessage }
		),
	]);
	const rows = docs.map((d): ApplicationRow => {
		const person = personOrUnknown(people, d.userId);
		const fact: ApplicantFacts = facts.get(String(d.userId)) ?? NO_FACTS;
		const createdAt = d.createdAt ?? d._id.getTimestamp();
		const ticket = tickets.get(String(d.ticketId));
		const position: StaffPosition = positionOf(d);
		const status = applicationStatus(d, ticket?.status ?? null, fact.role);
		return {
			applicant: {
				avatar: person.avatar || null,
				id: person.id,
				name: person.name,
				role: fact.role,
				steamId: d.steamId || person.steamId,
			},
			createdAt: createdAt.toISOString(),
			eligibility: applicantEligibility(position, fact),
			id: String(d._id),
			position,
			status,
			ticketNumber: ticket?.number ?? null,
		};
	});
	return { rows, tickets };
}

/** Rows read per round when status or eligibility filter in code. */
const SCAN_BATCH = 100;
/** At most this many rows read per request; the cursor goes on from there. */
const SCAN_MAX = 1000;

const matches = (row: ApplicationRow, query: ApplicationListQuery) =>
	(query.status === "all" || row.status === query.status) &&
	(query.eligibility === "all" ||
		row.eligibility.eligible === (query.eligibility === "eligible"));

const cursorOf = (d: ApplicationDoc) =>
	encodeCursor(d.createdAt ?? d._id.getTimestamp(), d._id);

/**
 * GET /api/admin/applications: newest first, cursor pages. Role, date and
 * applicant filter in Mongo; status and eligibility are read per row, so
 * one request reads up to SCAN_MAX rows and a page can come back short with
 * a cursor to go on (the list's "Load more" keeps reading).
 */
export async function listApplications(query: ApplicationListQuery) {
	const and: Filter[] = [applicationFilter(query)];
	const words = searchWords(query.applicant);
	if (words.length > 0) {
		const perWord = await peopleOfRows(
			words,
			StaffApplicationModel,
			"userId",
			{},
			"userId"
		);
		for (const ids of perWord) {
			and.push({ userId: { $in: ids } });
		}
	}
	const items: ApplicationRow[] = [];
	let { cursor } = query;
	let scanned = 0;
	while (scanned < SCAN_MAX) {
		const batch = Math.min(SCAN_BATCH, SCAN_MAX - scanned);
		// biome-ignore lint/performance/noAwaitInLoops: each round starts where the last one ended
		const docs = await StaffApplicationModel.find({
			$and: [...and, cursorFilter(cursor, "createdAt", -1)],
		})
			.sort({ createdAt: -1, _id: -1 })
			.limit(batch + 1)
			.lean<ApplicationDoc[]>()
			.exec();
		const more = docs.length > batch;
		const page = docs.slice(0, batch);
		const { rows } = await toRows(page);
		for (const [i, row] of rows.entries()) {
			scanned += 1;
			if (matches(row, query)) {
				items.push(row);
			}
			const doc = page[i] as ApplicationDoc;
			const last = i === rows.length - 1;
			if (items.length === query.limit) {
				return { items, nextCursor: last && !more ? null : cursorOf(doc) };
			}
			cursor = cursorOf(doc);
		}
		if (!more) {
			return { items, nextCursor: null };
		}
	}
	return { items, nextCursor: cursor ?? null };
}

async function loadDoc(id: string): Promise<ApplicationDoc> {
	const doc = await StaffApplicationModel.findById(id)
		.lean<ApplicationDoc>()
		.exec();
	if (!doc) {
		throw supportNotFound("This application does not exist.");
	}
	return doc;
}

export { loadDoc as loadApplicationDoc };

/** GET /api/admin/applications/:id: the row, answers, pitch and who did what. */
export async function getApplication(id: string): Promise<ApplicationDetail> {
	const doc = await loadDoc(id);
	const [{ rows, tickets }, names] = await Promise.all([
		toRows([doc], true),
		namesOf([doc.acceptedBy, doc.addedBy]),
	]);
	const row = rows[0] as ApplicationRow;
	const ticket = tickets.get(String(doc.ticketId));
	return {
		...row,
		acceptedAt: doc.acceptedAt ? doc.acceptedAt.toISOString() : null,
		acceptedBy: staffRef(doc.acceptedBy, names),
		addedBy: staffRef(doc.addedBy, names),
		answers: parseApplicationAnswers(
			ticketText(ticket?.message ?? "", doc.createdAt)
		),
		listed: Boolean(doc.listed),
		pitch: doc.pitch ?? "",
		statusSet: isStatus(doc.status),
		supporters: doc.supporters ?? 0,
		ticketStatus: ticket?.status ?? null,
	};
}

/**
 * GET /api/admin/applications/by-ticket/:number: the application a
 * number belongs to, so an old ticket link opens its page in
 * /admin/applications.
 */
export async function applicationOfTicket(
	number: number
): Promise<{ id: string }> {
	const ticketId = await caseIdOfNumber(number);
	const doc = ticketId
		? await StaffApplicationModel.findOne({ ticketId }, { _id: 1 })
				.sort({ _id: -1 })
				.lean<{ _id: ObjectIdType }>()
				.exec()
		: null;
	if (!doc) {
		throw supportNotFound("This ticket has no application.");
	}
	return { id: String(doc._id) };
}
