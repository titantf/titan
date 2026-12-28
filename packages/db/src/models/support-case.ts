// The shape every support record shares: a support ticket (./support.ts), a
// bug report (./support-bugs.ts), a player or content report
// (./support-player-reports.ts) and the conversation of a staff application
// (./support-applications.ts) or a sponsorship request
// (./support-sponsorships.ts, #1629). Each kind has its own collections,
// for the records and for their messages, made from the two schemas here, so
// one set of services (the server's services/support/cases.ts) opens, answers
// and closes all of them. Numbers come from one counter ("ticket"), so a
// number names one record whatever its kind.
import { CONTENT_REPORT_TYPES, TICKET_SOURCES } from "@hype/contracts/support";
import { TICKET_PRIORITIES } from "@hype/contracts/support-bulk";
import { Schema } from "mongoose";

import { legacyField, legacyPlugin } from "../lib/legacy";
import {
	ticketAttachmentSchema,
	ticketBugSchema,
} from "./support-ticket-parts";

const { ObjectId } = Schema.Types;

/** Legacy int status (kept numeric so "ORDER BY status DESC" keeps its meaning). */
export const TICKET_STATUS = {
	closed: 0,
	open: 1,
	supportReply: 2,
	userReply: 3,
} as const;
export type TicketStatus = (typeof TICKET_STATUS)[keyof typeof TICKET_STATUS];
export const TICKET_STATUS_LABELS: Record<TicketStatus, string> = {
	0: "Closed",
	1: "Open",
	2: "Support Reply",
	3: "User Reply",
};

/** What a ticket is about, for reports / orders (dedupe + deep links). */
export const TICKET_REF_TYPES = [
	...CONTENT_REPORT_TYPES,
	"player",
	"bug",
	"application",
	"sponsorship",
	"startup_order",
] as const;
export type TicketRefType = (typeof TICKET_REF_TYPES)[number];

/**
 * The public GitHub issue of a bug report (new, #972; the server's
 * services/support/github-issues). Absent until the filer looks at it.
 */
const ticketGithubSchema = new Schema(
	{
		/** Tries so far; the job stops after a few, staff can still file by hand. */
		attempts: { type: Number },
		/** A filer is working on it since (one at a time across replicas). */
		claimAt: { type: Date },
		/** Same bug as this earlier report: added as a comment to its issue. */
		duplicateOf: { type: Number },
		/** Last failure; retried by the job. */
		error: { type: String },
		filedAt: { type: Date },
		/** Issue number in the code repo. */
		issue: { type: Number },
		/**
		 * Last post sent to GitHub whose answer may have been lost; a retry
		 * looks there for the report's marker before posting again.
		 */
		postedAt: { type: Date },
		/**
		 * Not filed on purpose: "staff" (Don't file), "staff-test", "not-a-bug",
		 * "exploit" (staff only).
		 */
		skip: { type: String },
		url: { type: String },
	},
	{ _id: false }
);

/** Schema of one kind of support record, kept in `collection`. */
export function supportCaseSchema(collection: string) {
	const schema = new Schema(
		{
			...legacyField, // id
			/** Staff member working on it (new, #785); absent = nobody. */
			assigneeId: { ref: "User", type: ObjectId },
			attachments: { default: undefined, type: [ticketAttachmentSchema] },
			/** Staff triage of a bug report (new, #1363): severity and area. */
			bug: { default: undefined, type: ticketBugSchema },
			category: { required: true, trim: true, type: String }, // category
			github: { default: undefined, type: ticketGithubSchema },
			lastReplyAt: { type: Date }, // derived (support_reply max(date))
			message: { default: "", type: String }, // message (markdown)
			number: { required: true, type: Number }, // id (display "Ticket #")
			/** Staff triage priority (new, #785); absent = normal. */
			priority: { enum: TICKET_PRIORITIES, type: String },
			ref: {
				id: { type: String },
				/** Player reports: the reported player's SteamID64 (new, #2061). */
				steamId: { type: String },
				type: { enum: TICKET_REF_TYPES, type: String },
			},
			/** When staff last reopened it: counts as activity for the 12 month close. */
			reopenedAt: { type: Date },
			replyCount: { default: 0, type: Number }, // derived
			/** A comment report staff closed with "show it again" (new, #201). */
			restoredAt: { type: Date },
			/** Where it was opened (TICKET_SOURCES); absent = the website. */
			source: { enum: TICKET_SOURCES, type: String },
			status: {
				default: TICKET_STATUS.open,
				enum: Object.values(TICKET_STATUS),
				type: Number,
			}, // status
			steamId: { type: String }, // steamid (Steam3 → SteamID64), denormalized
			subject: { required: true, trim: true, type: String }, // subject
			/** Staff labels (new, #785): lower-case-dashed, at most 10. */
			tags: { default: undefined, type: [String] },
			userId: { ref: "User", required: true, type: ObjectId }, // steamid → user
		},
		{ collection, timestamps: true } // createdAt ← date
	);
	schema.plugin(legacyPlugin);
	schema.index({ number: 1 }, { unique: true });
	schema.index({ userId: 1, status: -1, number: -1 });
	schema.index({ status: -1, number: -1 });
	// The staff board's "Done lately" (apps/server services/admin/board/cases.ts).
	schema.index({ status: 1, updatedAt: -1 });
	// Staff queues (apps/server services/support/ticket-list.ts): queue, group and
	// category clauses on `category`, the status filter, newest/oldest by `number`;
	// the facet counts group by (category, status) from this index alone.
	schema.index({ category: 1, status: 1, number: -1 });
	schema.index(
		{ userId: 1, "ref.type": 1, "ref.id": 1 },
		{ partialFilterExpression: { "ref.type": { $gt: "" } } }
	);
	// Reports of a page of comments, whoever filed them (services/support/reported-comments.ts).
	schema.index(
		{ "ref.type": 1, "ref.id": 1 },
		{ partialFilterExpression: { "ref.type": { $gt: "" } } }
	);
	return schema;
}

/**
 * Schema of the messages of one kind of record (model name `record`), kept in
 * `collection`. The record's own text is its `message`; `ticketId` is the
 * record a message belongs to, by the same name for every kind.
 */
export function supportCaseMessageSchema(collection: string, record: string) {
	const schema = new Schema(
		{
			...legacyField, // id
			message: { required: true, type: String }, // message (markdown)
			staff: { default: false, type: Boolean }, // staff
			steamId: { type: String }, // steamid (author), denormalized
			ticketId: { ref: record, required: true, type: ObjectId }, // ticket
			userId: { ref: "User", required: true, type: ObjectId }, // steamid → user
		},
		{ collection, timestamps: true } // createdAt ← date
	);
	schema.plugin(legacyPlugin);
	schema.index({ ticketId: 1, createdAt: 1 });
	return schema;
}
