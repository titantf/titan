// Request/response contracts of /api/support/* (server: apps/server/src/routes/support,
// services/support). Shared by web and native.
import type { OwnerAccess } from "./owner-access";
import type { TicketPriority } from "./support-bulk";
import type { TicketTopic } from "./support-topics";

/* -------------------------------- requests -------------------------------- */

/** Content a player can report (POST /api/support/reports). */
export const CONTENT_REPORT_TYPES = [
	"post",
	"comment",
	"profile_comment",
	"forum_comment",
	"forum_thread",
	"trade_post",
	// A finished trade, by a player who was in it, and a rating, by the rated
	// player (#1695).
	"trade_offer",
	"trade_rating",
	"contract",
	// A Titan+ member's own profile theme, by the design's id (#1783).
	"profile_theme",
	// A private message, by the player who got it (#249).
	"private_message",
	// A message in a guild or group chat, by a member who can read it (#1964).
	"group_message",
	// Pictures in a member's own nameplate or avatar frame, by their SteamID (#1630).
	"profile_look",
	// A picture of a wall or a map's gallery (./gallery-picture-report, #2062).
	"gallery_picture",
] as const;
export type ContentReportType = (typeof CONTENT_REPORT_TYPES)[number];

/** Reports of comments (#201): the comment folds for the player who reported it. */
export const COMMENT_REPORT_TYPES = [
	"comment",
	"profile_comment",
	"forum_comment",
] as const satisfies readonly ContentReportType[];
export type CommentReportType = (typeof COMMENT_REPORT_TYPES)[number];

/**
 * Why a comment is folded for this viewer (#201), with "Show anyway":
 * `reported` they reported it; `reviewing` several players did and staff
 * have not closed those reports yet. Absent: it shows.
 */
export type CommentFold = "reported" | "reviewing";

/** Max length of a content report `reason` (server-enforced). */
export const REPORT_REASON_MAX = 2000;

export interface ContentReportRequest {
	reason: string;
	targetId: string;
	type: ContentReportType;
}

/**
 * Where a ticket was opened: the website, the Discord bot (/bug, /ticket),
 * the Steam bot's chat (!bug, !ticket) or the game (!report). A ticket stored
 * without one is from the website.
 */
export const TICKET_SOURCES = ["site", "discord", "steam", "game"] as const;
export type TicketSource = (typeof TICKET_SOURCES)[number];

export const TICKET_SOURCE_LABELS: Record<TicketSource, string> = {
	discord: "Discord",
	game: "In game",
	site: "Website",
	steam: "Steam chat",
};

/**
 * A ticket's category in the words people read. The stored name of one keeps
 * the old site's spelling, so old and new tickets stay in one category.
 */
export const ticketCategoryLabel = (category: string): string =>
	category === "Harrassment" ? "Harassment" : category;

/* -------------------------------- responses ------------------------------- */

/** A file sent with a ticket (Discord /bug and /ticket). */
export interface TicketAttachment {
	contentType: string;
	id: string;
	name: string;
	size: number;
	/** Where the owner and staff open it (signed-in, same site). */
	url: string;
}

export interface Person {
	avatar: string;
	id: string;
	level: number;
	name: string;
	nameColor: string;
	/** Rebirths so far, for the badge window (#1916). Absent without one. */
	rebirths?: number;
	role: string;
	steamId: string | null;
}

export interface TicketListItem {
	/** Staff list only (#785): who is on it; null = nobody. */
	assignee?: Pick<Person, "avatar" | "id" | "name"> | null;
	category: string;
	createdAt: string;
	id: string;
	/** Own list only (#1629): what the row is; a ban appeal has its own page. */
	kind?:
		| "appeal"
		| "application"
		| "bug"
		| "map-request"
		| "order"
		| "report"
		| "sponsorship"
		| "ticket"
		| "titanium";
	lastReplyAt: string | null;
	number: number;
	owner?: Person;
	/** Staff list only (#785). */
	priority?: TicketPriority;
	replyCount: number;
	source: TicketSource;
	status: number;
	statusLabel: string;
	subject: string;
	/** Staff list only (#785): staff labels. */
	tags?: string[];
}

export interface TicketThread {
	replies: {
		author: Person;
		createdAt: string;
		html: string;
		id: string;
		staff: boolean;
	}[];
	ticket: {
		attachments: TicketAttachment[];
		category: string;
		createdAt: string;
		html: string;
		id: string;
		number: number;
		owner: Person;
		ref: { id: string | null; type: string } | null;
		/** Staff view of a bug ticket only (#972): its public GitHub issue. */
		github?: TicketGithub | null;
		/**
		 * Staff view only (#1363): the admin page that holds this ticket now
		 * (a bug report's own page); the old ticket page sends staff there.
		 */
		section?: string | null;
		source: TicketSource;
		status: number;
		statusLabel: string;
		subject: string;
	};
	/** Its public topic (#166); null: a ticket that can never have one. */
	topic?: TicketTopic | null;
}

/** The public GitHub issue of a bug ticket (#972), for staff. */
export interface TicketGithub {
	/** Same bug as this earlier ticket: added as a comment to its issue. */
	duplicateOf: number | null;
	/** The server files issues (it has a GitHub token). */
	enabled: boolean;
	/** Last failure; the server retries. */
	error: string | null;
	issue: number | null;
	/** Not filed on purpose: "staff" (Don't file), "staff-test", "not-a-bug". */
	skip: string | null;
	url: string | null;
}

export interface TicketCategoryGroup {
	label: string;
	options: readonly string[];
}

export interface SubmissionRow {
	createdAt: string | null;
	id: string;
	status: number;
	statusLabel: string;
	ticketNumber: number | null;
	type: string;
}

export type ServerStatus =
	| "pending_payment"
	| "pending_setup"
	| "active"
	| "pending_cancellation"
	| "cancelled"
	| "expired";

export type InvoiceStatus =
	| "pending_payment"
	| "paid"
	| "pending_setup"
	| "expired"
	| "cancelled";

export interface PayOptions {
	keys: number | null;
	paypal: string;
	/** Steam trade offer link; null when the site takes no manual Steam trade. */
	steam: string | null;
}

export interface SponsoredServer {
	amountCents: number;
	customIp: string;
	endedAt: string | null;
	gamemode: string;
	hostname: string;
	id: string;
	ip: string;
	nextPaymentAt: string;
	number: number;
	plan: string;
	region: string;
	slots: number;
	startedAt: string;
	status: ServerStatus;
}

export interface Billing {
	dueSoon: boolean;
	invoiceOn: string;
	nextPaymentAt: string;
	/** Null for root on somebody else's: the owner pays. */
	pay: PayOptions | null;
}

export interface InvoiceRow {
	description: string;
	id: string;
	issuedAt: string;
	itemId: string;
	number: number;
	order?: { gamemode: string; number: number; status: ServerStatus } | null;
	owner?: Person;
	paidAt: string | null;
	priceCents: number;
	qty: number;
	state: "paid" | "expired" | "due";
	status: InvoiceStatus;
	txAmount: string;
	txGateway: string;
	txId: string;
}

export interface ServerDetail {
	access: OwnerAccess;
	billing: Billing | null;
	canCancel: boolean;
	canEdit: boolean;
	invoices: InvoiceRow[];
	lastPayment: InvoiceRow | null;
	live: LiveStatus | null;
	owner: Person | null;
	server: SponsoredServer;
}

export interface InvoiceView {
	access: OwnerAccess;
	canEdit: boolean;
	display: "unpaid" | "paid" | "expired";
	invoice: InvoiceRow & {
		totals: {
			feeCents: number;
			subtotalCents: number;
			taxCents: number;
			totalCents: number;
		};
	};
	order: SponsoredServer | null;
	owner: Person;
	/** Null when paid or expired, and for root on somebody else's. */
	pay: PayOptions | null;
	/** Unpaid: when it expires (#2065). Null when paid or expired. */
	payBy: string | null;
	transaction: {
		amount: string;
		date: string | null;
		gateway: string;
		id: string;
	} | null;
}

/**
 * GET /api/support/startups/meta. Prices are live (titantf/titan#672): the
 * Alchemy plan a sponsored server runs on, a term costs its monthly price
 * times the months, and keys are that price over the site key price, rounded
 * up (null when no key price is set).
 */
export interface StartupMeta {
	hosting: {
		id: string;
		memoryMb: number;
		monthlyCents: number;
		name: string;
		vcpu: number;
	};
	/** Site key price in cents, or null when unset. */
	keyCents: number | null;
	plans: {
		cents: number;
		id: "Monthly" | "Biannually" | "Annually";
		itemId: string;
		keys: number | null;
		months: number;
	}[];
	regions: string[];
	suggestions: { name: string; note: string }[];
}

export interface LiveStatus {
	connecting: number;
	map: string;
	maxPlayers: number;
	online: boolean;
	players: number;
}
