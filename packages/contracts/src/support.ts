// Request/response contracts of /api/support/* (server: apps/server/src/routes/support,
// services/support). Shared by web and native.
/* -------------------------------- requests -------------------------------- */

/** Content a player can report (POST /api/support/reports). */
export const CONTENT_REPORT_TYPES = [
	"post",
	"comment",
	"profile_comment",
	"forum_comment",
	"forum_thread",
	"trade_post",
	"contract",
] as const;
export type ContentReportType = (typeof CONTENT_REPORT_TYPES)[number];

/** Max length of a content report `reason` (server-enforced). */
export const REPORT_REASON_MAX = 2000;

export interface ContentReportRequest {
	reason: string;
	targetId: string;
	type: ContentReportType;
}

/* -------------------------------- responses ------------------------------- */

export interface Person {
	avatar: string;
	id: string;
	level: number;
	name: string;
	nameColor: string;
	role: string;
	steamId: string | null;
}

export interface TicketListItem {
	category: string;
	createdAt: string;
	id: string;
	lastReplyAt: string | null;
	number: number;
	owner?: Person;
	replyCount: number;
	status: number;
	statusLabel: string;
	subject: string;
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
		category: string;
		createdAt: string;
		html: string;
		id: string;
		number: number;
		owner: Person;
		ref: { id: string | null; type: string } | null;
		status: number;
		statusLabel: string;
		subject: string;
	};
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

export interface HelpCategorySummary {
	articleCount: number;
	description: string;
	id: string;
	name: string;
	priority: number;
	top: { number: number; title: string }[];
}

export interface HelpHome {
	categories: HelpCategorySummary[];
	featured: { html: string; number: number; title: string }[];
	generalCount: number;
	myArticleCount: number;
}

export type ArticleStatus = "published" | "pending" | "rejected";

export interface ArticleCard {
	category: { id: string | null; name: string };
	editedAt: string;
	excerpt: string;
	icon: string;
	id: string;
	number: number;
	status: ArticleStatus;
	title: string;
	views: number;
}

export interface HelpTopic {
	articles: ArticleCard[];
	elapsedSeconds: number;
	search: string | null;
	topic: { description: string; id: string; name: string };
	total: number;
}

export interface Votes {
	meh: number;
	no: number;
	total: number;
	yes: number;
	yesPercent: number | null;
}

export interface HelpArticleView {
	article: {
		author: Person;
		category: { id: string | null; name: string };
		content?: string;
		editedAt: string;
		featured: boolean;
		html: string;
		icon: string;
		id: string;
		number: number;
		status: ArticleStatus;
		title: string;
		views: number;
	};
	canModerate: boolean;
	myVote: number | null;
	next: { category: string; number: number; title: string } | null;
	related: { number: number; title: string }[];
	relatedTopics: { id: string; name: string }[];
	votes: Votes;
}

export interface HelpCategory {
	description: string;
	id: string;
	name: string;
	priority: number;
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
	pay: PayOptions;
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
	pay: PayOptions | null;
	transaction: {
		amount: string;
		date: string | null;
		gateway: string;
		id: string;
	} | null;
}

export interface StartupMeta {
	modification: { cents: number; keys: number };
	plans: {
		cents: number;
		id: "Monthly" | "Biannually" | "Annually";
		itemId: string;
		keys: number;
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
