// Work package: support
//
// Sponsored servers (startups/invoices) and support tickets. Reports and
// sponsorship requests (thin indexes over tickets) live in
// ./support-submissions, staff applications in ./staff-applications
// (re-exported below), the help center in ./support-help.
//
// Legacy tables (MySQL `titan`): support_ticket, support_reply, report,
// application, sponsorship, help_category, help_article, help_feedback,
// startup_order, startup_invoice. See `supportLegacyTableMap` at the bottom.
//
// Human-facing numbers (ticket #, invoice #, sponsored server #, article #) are
// kept as a sequential `number` (legacy rows keep their legacy id as number;
// new rows draw from `SupportCounter`, see `nextSupportNumber`).
import { CONTENT_REPORT_TYPES, TICKET_SOURCES } from "@hype/contracts/support";
import { TICKET_PRIORITIES } from "@hype/contracts/support-bulk";
import type { Model } from "mongoose";
import { type InferSchemaType, Schema } from "mongoose";

import { legacyField, legacyPlugin } from "../lib/legacy";
import { defineModel } from "../lib/model";

export * from "./staff-applications";
export * from "./support-relays";

const { ObjectId } = Schema.Types;

/* -------------------------------------------------------------------------- */
/* Counters for human-facing sequential numbers.                               */
/* -------------------------------------------------------------------------- */
const supportCounterSchema = new Schema(
	{
		_id: { required: true, type: String }, // e.g. "ticket", "invoice"
		seq: { default: 0, type: Number },
	},
	{ collection: "support_counters", versionKey: false }
);

export const SupportCounterModel = defineModel(
	"SupportCounter",
	supportCounterSchema
);
export type SupportCounter = InferSchemaType<typeof supportCounterSchema>;

/**
 * Next sequential number for `name`, never below the highest `number` already
 * stored in `model` (so imported legacy ids are never re-used).
 *
 * Deliberately runs OUTSIDE any transaction: single-document `$inc` is atomic,
 * and keeping the hot counter out of transactions avoids write conflicts under
 * concurrency (an aborted transaction just leaves a gap in the sequence).
 */
export async function nextSupportNumber(
	name: string,
	// biome-ignore lint/suspicious/noExplicitAny: any model with a numeric `number` field
	model: Model<any>
): Promise<number> {
	const top = await model
		.findOne({ number: { $type: "number" } }, { number: 1 })
		.sort({ number: -1 })
		.lean<{ number?: number }>();
	await SupportCounterModel.updateOne(
		{ _id: name },
		{ $max: { seq: top?.number ?? 0 } },
		{ upsert: true }
	);
	const doc = await SupportCounterModel.findOneAndUpdate(
		{ _id: name },
		{ $inc: { seq: 1 } },
		{ returnDocument: "after" }
	).lean<{ seq: number }>();
	if (!doc) {
		throw new Error(`counter ${name} missing`);
	}
	return doc.seq;
}

/* -------------------------------------------------------------------------- */
/* SupportTicket — legacy `support_ticket`.                                    */
/* -------------------------------------------------------------------------- */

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
 * A file sent with a ticket (Discord /bug and /ticket). The bytes live in
 * upload storage under `key` (the server's services/support/ticket-attachments);
 * the ticket keeps what the thread view shows.
 */
const ticketAttachmentSchema = new Schema(
	{
		contentType: { required: true, type: String },
		key: { required: true, type: String },
		name: { required: true, type: String },
		size: { required: true, type: Number },
	},
	{ _id: true }
);

/**
 * The public GitHub issue of a bug ticket (new, #972; the server's
 * services/support/github-issues). Absent until the filer looks at it.
 */
const ticketGithubSchema = new Schema(
	{
		/** Tries so far; the job stops after a few, staff can still file by hand. */
		attempts: { type: Number },
		/** A filer is working on it since (one at a time across replicas). */
		claimAt: { type: Date },
		/** Same bug as this earlier ticket: added as a comment to its issue. */
		duplicateOf: { type: Number },
		/** Last failure; retried by the job. */
		error: { type: String },
		filedAt: { type: Date },
		/** Issue number in the code repo. */
		issue: { type: Number },
		/** Not filed on purpose: "staff" (Don't file), "staff-test", "not-a-bug". */
		skip: { type: String },
		url: { type: String },
	},
	{ _id: false }
);

const supportTicketSchema = new Schema(
	{
		...legacyField, // id
		/** Staff member working on it (new, #785); absent = nobody. */
		assigneeId: { ref: "User", type: ObjectId },
		attachments: { default: undefined, type: [ticketAttachmentSchema] },
		category: { required: true, trim: true, type: String }, // category
		github: { default: undefined, type: ticketGithubSchema },
		lastReplyAt: { type: Date }, // derived (support_reply max(date))
		message: { default: "", type: String }, // message (markdown)
		number: { required: true, type: Number }, // id (display "Ticket #")
		/** Staff triage priority (new, #785); absent = normal. */
		priority: { enum: TICKET_PRIORITIES, type: String },
		ref: {
			id: { type: String },
			type: { enum: TICKET_REF_TYPES, type: String },
		},
		replyCount: { default: 0, type: Number }, // derived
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
	{ collection: "support_tickets", timestamps: true } // createdAt ← date
);
supportTicketSchema.plugin(legacyPlugin);
supportTicketSchema.index({ number: 1 }, { unique: true });
supportTicketSchema.index({ userId: 1, status: -1, number: -1 });
supportTicketSchema.index({ status: -1, number: -1 });
// Staff queues (apps/server services/support/ticket-list.ts): queue, group and
// category clauses on `category`, the status filter, newest/oldest by `number`;
// the facet counts group by (category, status) from this index alone.
supportTicketSchema.index({ category: 1, status: 1, number: -1 });
supportTicketSchema.index(
	{ userId: 1, "ref.type": 1, "ref.id": 1 },
	{ partialFilterExpression: { "ref.type": { $gt: "" } } }
);

export const SupportTicketModel = defineModel(
	"SupportTicket",
	supportTicketSchema
);
export type SupportTicket = InferSchemaType<typeof supportTicketSchema>;

/* -------------------------------------------------------------------------- */
/* SupportReply — legacy `support_reply`.                                      */
/* -------------------------------------------------------------------------- */
const supportReplySchema = new Schema(
	{
		...legacyField, // id
		message: { required: true, type: String }, // message (markdown)
		staff: { default: false, type: Boolean }, // staff
		steamId: { type: String }, // steamid (author), denormalized
		ticketId: { ref: "SupportTicket", required: true, type: ObjectId }, // ticket
		userId: { ref: "User", required: true, type: ObjectId }, // steamid → user
	},
	{ collection: "support_replies", timestamps: true } // createdAt ← date
);
supportReplySchema.plugin(legacyPlugin);
supportReplySchema.index({ ticketId: 1, createdAt: 1 });

export const SupportReplyModel = defineModel(
	"SupportReply",
	supportReplySchema
);
export type SupportReply = InferSchemaType<typeof supportReplySchema>;

/* -------------------------------------------------------------------------- */
/* Sponsored servers — legacy `startup_order`, `startup_invoice`.              */
/* -------------------------------------------------------------------------- */
export const STARTUP_PLANS = ["Monthly", "Biannually", "Annually"] as const;
export type StartupPlan = (typeof STARTUP_PLANS)[number];

export const STARTUP_ORDER_STATUSES = [
	"pending_payment",
	"pending_setup",
	"active",
	"pending_cancellation",
	"cancelled",
	"expired",
] as const;
export type StartupOrderStatus = (typeof STARTUP_ORDER_STATUSES)[number];

export const STARTUP_INVOICE_STATUSES = [
	"pending_payment",
	"paid",
	"pending_setup",
	"expired",
	"cancelled",
] as const;
export type StartupInvoiceStatus = (typeof STARTUP_INVOICE_STATUSES)[number];

export const STARTUP_TX_GATEWAYS = ["-", "Steam", "Paypal"] as const;
export type StartupTxGateway = (typeof STARTUP_TX_GATEWAYS)[number];

const startupOrderSchema = new Schema(
	{
		...legacyField, // id
		amountCents: { required: true, type: Number }, // amount (DECIMAL USD → cents)
		customIp: { default: "", trim: true, type: String }, // customip
		endedAt: { type: Date }, // ended
		gamemode: { required: true, trim: true, type: String }, // gamemode
		hostname: { default: "", trim: true, type: String }, // hostname ("Sponsor ID")
		idempotencyKey: { type: String }, // new: double-submit guard for /order
		ip: { default: "", trim: true, type: String }, // ip (→ heartbeat node serverip)
		nextPaymentAt: { required: true, type: Date }, // next_payment
		number: { required: true, type: Number }, // id (display / URL)
		plan: { enum: STARTUP_PLANS, required: true, type: String }, // plan
		region: { required: true, trim: true, type: String }, // region
		slots: { default: 0, type: Number }, // slots (varchar → int)
		startedAt: { default: Date.now, type: Date }, // started
		status: {
			default: "pending_payment",
			enum: STARTUP_ORDER_STATUSES,
			type: String,
		}, // status
		steamId: { type: String }, // steamid (sponsor), denormalized
		ticketId: { ref: "SupportTicket", type: ObjectId }, // ticket_id
		userId: { ref: "User", required: true, type: ObjectId }, // steamid → user
	},
	{ collection: "startup_orders", timestamps: true }
);
startupOrderSchema.plugin(legacyPlugin);
startupOrderSchema.index({ number: 1 }, { unique: true });
startupOrderSchema.index({ userId: 1, status: 1, startedAt: -1 });
startupOrderSchema.index({ status: 1, nextPaymentAt: 1 });
startupOrderSchema.index(
	{ userId: 1, idempotencyKey: 1 },
	{
		partialFilterExpression: { idempotencyKey: { $gt: "" } },
		unique: true,
	}
);

export const StartupOrderModel = defineModel(
	"StartupOrder",
	startupOrderSchema
);
export type StartupOrder = InferSchemaType<typeof startupOrderSchema>;

const startupInvoiceSchema = new Schema(
	{
		...legacyField, // id
		cycleDue: { type: Date }, // new: next_payment this renewal invoice bills for (dedupe)
		description: { required: true, trim: true, type: String }, // description
		issuedAt: { default: Date.now, type: Date }, // date
		itemId: { required: true, trim: true, type: String }, // item_id
		number: { required: true, type: Number }, // id (invoice #)
		orderId: { ref: "StartupOrder", required: true, type: ObjectId }, // startup_id
		paidAt: { default: null, type: Date }, // tx_date (0 → null)
		priceCents: { required: true, type: Number }, // price (DECIMAL USD → cents)
		qty: { default: 1, type: Number }, // qty
		reminderSentAt: { type: Date }, // new: payment reminder sent (once)
		status: {
			default: "pending_payment",
			enum: STARTUP_INVOICE_STATUSES,
			type: String,
		}, // status
		txAmount: { default: "", trim: true, type: String }, // tx_amount (free text, e.g. "4 Mann Co. Supply Crate Keys")
		txGateway: { default: "-", enum: STARTUP_TX_GATEWAYS, type: String }, // tx_gateway
		txId: { default: "", trim: true, type: String }, // tx_id
		userId: { ref: "User", required: true, type: ObjectId }, // new: denormalized order owner
	},
	{ collection: "startup_invoices", timestamps: true }
);
startupInvoiceSchema.plugin(legacyPlugin);
startupInvoiceSchema.index({ number: 1 }, { unique: true });
startupInvoiceSchema.index({ orderId: 1, number: -1 });
startupInvoiceSchema.index({ userId: 1, number: -1 });
startupInvoiceSchema.index({ status: 1, issuedAt: 1 });
startupInvoiceSchema.index(
	{ orderId: 1, cycleDue: 1 },
	{ partialFilterExpression: { cycleDue: { $exists: true } }, unique: true }
);

export const StartupInvoiceModel = defineModel(
	"StartupInvoice",
	startupInvoiceSchema
);
export type StartupInvoice = InferSchemaType<typeof startupInvoiceSchema>;

/* -------------------------------------------------------------------------- */
/* Legacy table map (migration tooling).                                       */
/* -------------------------------------------------------------------------- */
export const supportLegacyTableMap = {
	application: {
		collection: "staff_applications",
		fields: {
			date: "createdAt",
			id: "legacyId",
			steamid: "userId", // + steamId (SteamID64)
			ticket: "ticketId",
			type: "type", // position derived: always "moderator" in legacy data
		},
		model: "StaffApplication",
		refs: { steamid: "User", ticket: "SupportTicket" },
	},
	help_article: {
		collection: "help_articles",
		fields: {
			category: "categoryId", // 0 → null (general)
			content: "content", // unescape legacy \\n \\r \\' \\" sequences on import
			date: "editedAt",
			featured: "featured",
			icon: "icon",
			id: "legacyId", // also copied to `number`
			pending: "status", // 0 published, 1 pending, 2 rejected
			steamid: "authorId", // + steamId (SteamID64)
			title: "title",
			views: "views",
		},
		model: "HelpArticle",
		refs: { category: "HelpCategory", steamid: "User" },
	},
	help_category: {
		collection: "help_categories",
		fields: {
			description: "description",
			id: "legacyId",
			name: "name",
			priority: "priority",
		},
		model: "HelpCategory",
		refs: {},
	},
	help_feedback: {
		collection: "help_feedback",
		fields: {
			article: "articleId",
			date: "updatedAt",
			id: "legacyId",
			response: "response",
			steamid: "userId", // + steamId (SteamID64)
		},
		model: "HelpFeedback",
		refs: { article: "HelpArticle", steamid: "User" },
	},
	report: {
		collection: "support_reports",
		fields: {
			date: "createdAt",
			id: "legacyId",
			steamid: "userId", // + steamId (SteamID64)
			ticket: "ticketId",
			type: "type", // kind derived: "Bug Report" → bug, else player
		},
		model: "SupportReport",
		refs: { steamid: "User", ticket: "SupportTicket" },
	},
	sponsorship: {
		collection: "sponsorship_requests",
		fields: {
			date: "createdAt",
			id: "legacyId",
			steamid: "userId", // + steamId (SteamID64)
			ticket: "ticketId",
			type: "type", // link parsed from "YouTube Sponsorship (<link>)"
		},
		model: "SponsorshipRequest",
		refs: { steamid: "User", ticket: "SupportTicket" },
	},
	startup_invoice: {
		collection: "startup_invoices",
		fields: {
			date: "issuedAt",
			description: "description",
			id: "legacyId", // also copied to `number`
			item_id: "itemId", // legacy "startup_yearly" normalised to "startup_annually"
			price: "priceCents", // DECIMAL USD × 100
			qty: "qty",
			startup_id: "orderId", // + userId copied from the order
			status: "status",
			tx_amount: "txAmount",
			tx_date: "paidAt", // 0 → null
			tx_gateway: "txGateway",
			tx_id: "txId",
		},
		model: "StartupInvoice",
		refs: { startup_id: "StartupOrder" },
	},
	startup_order: {
		collection: "startup_orders",
		fields: {
			amount: "amountCents", // DECIMAL USD × 100
			customip: "customIp",
			ended: "endedAt", // 0 → null
			gamemode: "gamemode",
			hostname: "hostname",
			id: "legacyId", // also copied to `number`
			ip: "ip",
			next_payment: "nextPaymentAt",
			plan: "plan", // "Yearly" normalised to "Annually"
			region: "region",
			slots: "slots", // varchar → int (non-numeric → 0)
			started: "startedAt",
			status: "status",
			steamid: "userId", // + steamId (SteamID64)
			ticket_id: "ticketId",
		},
		model: "StartupOrder",
		refs: { steamid: "User", ticket_id: "SupportTicket" },
	},
	support_reply: {
		collection: "support_replies",
		fields: {
			date: "createdAt",
			id: "legacyId",
			message: "message", // unescape legacy \\n \\r sequences on import
			staff: "staff",
			steamid: "userId", // + steamId (SteamID64)
			ticket: "ticketId",
		},
		model: "SupportReply",
		refs: { steamid: "User", ticket: "SupportTicket" },
	},
	support_ticket: {
		collection: "support_tickets",
		fields: {
			category: "category",
			date: "createdAt",
			id: "legacyId", // also copied to `number`
			message: "message", // unescape legacy \\n \\r \\' \\" sequences on import
			status: "status",
			steamid: "userId", // + steamId (SteamID64)
			subject: "subject", // unescape \\' \\"
		},
		model: "SupportTicket",
		refs: { steamid: "User" },
	},
} as const;
