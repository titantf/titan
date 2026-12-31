// Site-owner ("master") consoles: invoices (external/admin invoices, _new/_edit_invoice.php)
// and server editing (_edit_server.php).
import type {
	InvoiceSort,
	SponsoredServerSort,
} from "@hype/contracts/staff-list-options";
import {
	StartupInvoiceModel,
	type StartupInvoiceStatus,
	StartupOrderModel,
	type StartupOrderStatus,
	type StartupTxGateway,
} from "@hype/db";
import { pageResult, parsePage } from "@hype/db/lib/pagination";
import { withTransaction } from "@hype/db/lib/tx";

import { logStaffAction } from "../../admin/logs";
import { searchWords } from "../../core/list-search";
import { findRowsPage } from "../../core/list-search-rows";
import { SupportError, supportNotFound } from "../errors";
import type { ClientSession } from "../mongo";
import { notifyUser } from "../notify";
import { loadPeople, personOrUnknown } from "../people";
import type { Actor } from "../tickets";
import { nextBillingDate } from "./billing-dates";
import {
	createInvoiceDoc,
	type InvoiceDoc,
	invoiceHref,
	liveStatusFor,
	type OrderDoc,
	toInvoiceRow,
	toServer,
} from "./shared";

/** The sponsor of an invoice or server, matched by name or SteamID. */
const SPONSOR = { by: "userId", field: "userId" } as const;

const INVOICE_ORDERS: Record<InvoiceSort, Record<string, 1 | -1>> = {
	newest: { number: -1 },
	oldest: { number: 1 },
	total: { priceCents: -1, number: -1 },
};

const SERVER_ORDERS: Record<SponsoredServerSort, Record<string, 1 | -1>> = {
	due: { nextPaymentAt: 1, number: -1 },
	newest: { number: -1 },
	oldest: { number: 1 },
};

/** Invoice fields a search reads (plus the number and the sponsor). */
const INVOICE_SEARCH_FIELDS = ["description", "itemId", "txId", "txAmount"];

/**
 * All invoices (newest first, or the asked order), optionally by status:
 * numbered pages. `q`
 * keeps invoices whose number, description, item, transaction or sponsor
 * (name or SteamID) holds every word.
 */
export async function adminListInvoices(query: {
	page?: number;
	limit?: number;
	q?: string;
	sort?: InvoiceSort;
	status?: StartupInvoiceStatus | undefined;
}) {
	const { page, limit, skip } = parsePage(query, { defaultLimit: 50 });
	const base = query.status ? { status: query.status } : {};
	const [docs, total] = await findRowsPage<InvoiceDoc>(
		StartupInvoiceModel,
		base,
		searchWords(query.q),
		{ fields: INVOICE_SEARCH_FIELDS, numberField: "number", person: SPONSOR },
		{ limit, skip, sort: INVOICE_ORDERS[query.sort ?? "newest"] }
	);
	const people = await loadPeople(docs.map((d) => d.userId));
	return pageResult(
		docs.map((d) => ({
			...toInvoiceRow(d),
			owner: personOrUnknown(people, d.userId),
		})),
		total,
		{ limit, page }
	);
}

/** Sponsored server fields a search reads (plus the number and the sponsor). */
const ORDER_SEARCH_FIELDS = [
	"gamemode",
	"hostname",
	"region",
	"ip",
	"customIp",
	"plan",
];

/**
 * All sponsored orders (newest first, or the asked order), optionally by
 * status: numbered pages.
 * `q` keeps servers whose number, game mode, hostname, region, address, plan
 * or sponsor (name or SteamID) holds every word.
 */
export async function adminListOrders(query: {
	page?: number;
	limit?: number;
	q?: string;
	sort?: SponsoredServerSort;
	status?: StartupOrderStatus | undefined;
}) {
	const { page, limit, skip } = parsePage(query, { defaultLimit: 50 });
	const base = query.status ? { status: query.status } : {};
	const [orders, total] = await findRowsPage<OrderDoc>(
		StartupOrderModel,
		base,
		searchWords(query.q),
		{ fields: ORDER_SEARCH_FIELDS, numberField: "number", person: SPONSOR },
		{ limit, skip, sort: SERVER_ORDERS[query.sort ?? "newest"] }
	);
	const [people, live] = await Promise.all([
		loadPeople(orders.map((o) => o.userId)),
		liveStatusFor(orders.map((o) => o.ip ?? "")),
	]);
	return pageResult(
		orders.map((o) => ({
			...toServer(o),
			live: live.get(o.ip ?? "") ?? null,
			owner: personOrUnknown(people, o.userId),
		})),
		total,
		{ limit, page }
	);
}

export async function adminGetInvoice(number: number) {
	const invoice = await StartupInvoiceModel.findOne({
		number,
	}).lean<InvoiceDoc>();
	if (!invoice) {
		throw supportNotFound("Invoice not found.");
	}
	const [order, people] = await Promise.all([
		StartupOrderModel.findById(invoice.orderId).lean<OrderDoc>(),
		loadPeople([invoice.userId]),
	]);
	return {
		invoice: toInvoiceRow(invoice),
		order: order ? toServer(order) : null,
		owner: personOrUnknown(people, invoice.userId),
	};
}

export interface AdminInvoiceInput {
	description: string;
	itemId: string;
	paidAt?: Date | null;
	priceCents: number;
	status: StartupInvoiceStatus;
	txAmount?: string;
	txGateway?: StartupTxGateway;
	txId?: string;
}

/** _new_invoice.php: issue an invoice for an active sponsored server + notify the sponsor. */
export async function adminCreateInvoice(
	orderNumber: number,
	actor: Actor,
	input: AdminInvoiceInput
) {
	return await withTransaction(async (session) => {
		const order = await StartupOrderModel.findOne({
			number: orderNumber,
			status: "active",
		})
			.session(session)
			.lean<OrderDoc>();
		if (!order) {
			throw new SupportError(
				400,
				"INVALID_ORDER",
				"Invoices can only be issued to active sponsored servers."
			);
		}
		const invoice = await createInvoiceDoc(
			{ ...input, orderId: order._id, userId: order.userId },
			session
		);
		await notifyUser(
			order.userId,
			{
				category: "system",
				href: invoiceHref(invoice.number),
				message: "A new invoice has been issued to you.",
				ref: invoice.number,
				title: `Invoice #${invoice.number} Issued`,
				type: "support.invoice.issued",
			},
			session
		);
		await audit(
			actor,
			`issued startup invoice #${invoice.number} for order #${orderNumber}`,
			session
		);
		return { number: invoice.number };
	});
}

/** The status somebody else set stays: the form has to be opened again. */
const statusChanged = () =>
	new SupportError(
		409,
		"STALE",
		"The status changed in the meantime. Reload and try again."
	);

/**
 * _edit_invoice.php update. `statusWas`: the status the editor saw; the save
 * is refused when it is another one by now.
 */
export async function adminUpdateInvoice(
	number: number,
	actor: Actor,
	input: Partial<AdminInvoiceInput>,
	statusWas?: StartupInvoiceStatus
) {
	const set: Record<string, unknown> = {};
	for (const [k, v] of Object.entries(input)) {
		if (v !== undefined) {
			set[k] = v;
		}
	}
	const doc = await StartupInvoiceModel.findOneAndUpdate(
		{ number, ...(statusWas ? { status: statusWas } : {}) },
		{ $set: set },
		{ returnDocument: "after", runValidators: true }
	).lean<InvoiceDoc>();
	if (!doc) {
		if (statusWas && (await StartupInvoiceModel.exists({ number }))) {
			throw statusChanged();
		}
		throw supportNotFound("Invoice not found.");
	}
	await audit(
		actor,
		`updated startup invoice #${number}: ${Object.keys(set).sort().join(", ")}`
	);
	return toInvoiceRow(doc);
}

/** _edit_invoice.php "Send Notification for Successful Payment". */
export async function adminNotifyPaid(number: number, actor: Actor) {
	const doc = await StartupInvoiceModel.findOne(
		{ number },
		{ number: 1, userId: 1 }
	).lean();
	if (!doc) {
		throw supportNotFound("Invoice not found.");
	}
	await notifyUser(doc.userId, {
		category: "system",
		href: invoiceHref(doc.number),
		message: "We have received your payment for this invoice. Thank you.",
		ref: doc.number,
		title: `Invoice #${doc.number} Paid`,
		type: "support.invoice.paid",
	});
	await audit(actor, `sent the payment notice for startup invoice #${number}`);
	return { notified: true, number: doc.number };
}

export interface AdminServerInput {
	customIp?: string;
	gamemode?: string;
	hostname?: string;
	ip?: string;
	region?: string;
	slots?: number;
	status?: StartupOrderStatus;
}

export async function adminGetServer(number: number) {
	const order = await StartupOrderModel.findOne({ number }).lean<OrderDoc>();
	if (!order) {
		throw supportNotFound("Sponsored server not found.");
	}
	const people = await loadPeople([order.userId]);
	return {
		nextCycleAt: nextBillingDate(order),
		owner: personOrUnknown(people, order.userId),
		server: toServer(order),
	};
}

async function audit(actor: Actor, action: string, session?: ClientSession) {
	await logStaffAction(
		{ id: actor.userId, name: actor.name, steamId: actor.steamId },
		action,
		session ? { session } : {}
	);
}

/** _edit_server.php "Update" (server info + status; `statusWas` as above). */
export async function adminUpdateServer(
	number: number,
	actor: Actor,
	input: AdminServerInput,
	statusWas?: StartupOrderStatus
) {
	const set = Object.fromEntries(
		Object.entries(input).filter(([, v]) => v !== undefined)
	);
	if (input.status === "cancelled" || input.status === "expired") {
		set.endedAt = new Date();
	}
	const doc = await StartupOrderModel.findOneAndUpdate(
		{ number, ...(statusWas ? { status: statusWas } : {}) },
		{ $set: set },
		{ returnDocument: "after", runValidators: true }
	).lean<OrderDoc>();
	if (!doc) {
		if (statusWas && (await StartupOrderModel.exists({ number }))) {
			throw statusChanged();
		}
		throw supportNotFound("Sponsored server not found.");
	}
	await audit(
		actor,
		`updated sponsored server #${number} (${Object.keys(input).join(", ")})`
	);
	return toServer(doc);
}

/** _edit_server.php "Update Billing": set the next payment date. */
export async function adminSetNextPayment(
	number: number,
	actor: Actor,
	nextPaymentAt: Date
) {
	const doc = await StartupOrderModel.findOneAndUpdate(
		{ number },
		{ $set: { nextPaymentAt } },
		{ returnDocument: "after" }
	).lean<OrderDoc>();
	if (!doc) {
		throw supportNotFound("Sponsored server not found.");
	}
	await audit(
		actor,
		`set next payment of sponsored server #${number} to ${nextPaymentAt.toISOString()}`
	);
	return toServer(doc);
}

/**
 * _edit_server.php "Next Billing Cycle": push next payment by one plan period
 * (./billing-dates.ts). The expected current value guards against a double
 * click advancing twice.
 */
export async function adminAdvanceBillingCycle(
	number: number,
	actor: Actor,
	expectedNextPaymentAt: Date,
	reason?: string
) {
	const order = await StartupOrderModel.findOne({ number }).lean<OrderDoc>();
	if (!order) {
		throw supportNotFound("Sponsored server not found.");
	}
	const next = nextBillingDate(order);
	const doc = await StartupOrderModel.findOneAndUpdate(
		{ _id: order._id, nextPaymentAt: expectedNextPaymentAt },
		{ $set: { nextPaymentAt: next } },
		{ returnDocument: "after" }
	).lean<OrderDoc>();
	if (!doc) {
		throw new SupportError(
			409,
			"STALE",
			"The billing date changed in the meantime. Reload and try again."
		);
	}
	await audit(
		actor,
		`advanced sponsored server #${number} from ${order.nextPaymentAt.toISOString()} to the next billing cycle (${next.toISOString()})${reason ? ` (${reason})` : ""}`
	);
	return toServer(doc);
}
