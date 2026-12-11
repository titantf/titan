// Shared building blocks for sponsored servers (docs, row mappers, live status).
import { hasRole } from "@hype/auth";
import type {
	StartupInvoiceStatus,
	StartupOrderStatus,
	StartupPlan,
	StartupTxGateway,
} from "@hype/db";
import {
	GameServerModel,
	nextSupportNumber,
	StartupInvoiceModel,
} from "@hype/db";

import { isLive } from "../../servers/live-state/state";
import { loadLive } from "../../servers/live-state/store";
import { INVOICE_WINDOW_MS, payOptions } from "../constants";
import { supportForbidden } from "../errors";
import type { ClientSession, ObjectIdType } from "../mongo";
import type { Actor } from "../tickets";

export const DAY_MS = 86_400_000;

/** Site owner ("master" in legacy) — sees every sponsored server / invoice. */
export const isMaster = (role: string | null | undefined) =>
	hasRole(role, "root");

export const serverHref = (n: number) => `/startups/servers/${n}`;
export const invoiceHref = (n: number) => `/startups/invoices/${n}`;

export { isDuplicateKeyError as isDuplicateKey } from "@hype/db/lib/errors";
export interface InvoiceDocInput {
	cycleDue?: Date;
	description: string;
	issuedAt?: Date;
	itemId: string;
	orderId: ObjectIdType;
	paidAt?: Date | null;
	priceCents: number;
	status?: StartupInvoiceStatus;
	txAmount?: string;
	txGateway?: StartupTxGateway;
	txId?: string;
	userId: ObjectIdType;
}

export async function createInvoiceDoc(
	input: InvoiceDocInput,
	session: ClientSession
) {
	const number = await nextSupportNumber(
		"startup_invoice",
		StartupInvoiceModel
	);
	const [invoice] = await StartupInvoiceModel.create(
		[
			{
				...input,
				issuedAt: input.issuedAt ?? new Date(),
				number,
				qty: 1,
				status: input.status ?? "pending_payment",
			},
		],
		{ session }
	);
	if (!invoice) {
		throw new Error("invoice insert failed");
	}
	return invoice;
}

export interface OrderDoc {
	_id: ObjectIdType;
	amountCents: number;
	customIp?: string;
	endedAt?: Date | null;
	gamemode: string;
	hostname?: string;
	ip?: string;
	nextPaymentAt: Date;
	number: number;
	plan: StartupPlan;
	region: string;
	slots?: number;
	startedAt: Date;
	status: StartupOrderStatus;
	userId: ObjectIdType;
}

export interface InvoiceDoc {
	_id: ObjectIdType;
	description: string;
	issuedAt: Date;
	itemId: string;
	number: number;
	orderId: ObjectIdType;
	paidAt?: Date | null;
	priceCents: number;
	qty: number;
	status: StartupInvoiceStatus;
	txAmount?: string;
	txGateway?: StartupTxGateway;
	txId?: string;
	userId: ObjectIdType;
}

/** Billing block (server.php): invoice window is 10 days before next payment. */
export function billingInfo(order: OrderDoc, now = Date.now()) {
	if (order.status !== "active") {
		return null;
	}
	const due = order.nextPaymentAt.getTime();
	return {
		dueSoon: due - now < INVOICE_WINDOW_MS,
		invoiceOn: new Date(due - INVOICE_WINDOW_MS),
		nextPaymentAt: order.nextPaymentAt,
		pay: payOptions(order.amountCents),
	};
}

export const toServer = (o: OrderDoc) => ({
	amountCents: o.amountCents,
	customIp: o.customIp ?? "",
	endedAt: o.endedAt ?? null,
	gamemode: o.gamemode,
	hostname: o.hostname ?? "",
	id: String(o._id),
	ip: o.ip ?? "",
	nextPaymentAt: o.nextPaymentAt,
	number: o.number,
	plan: o.plan,
	region: o.region,
	slots: o.slots ?? 0,
	startedAt: o.startedAt,
	status: o.status,
});

/** Display status of an invoice row (server.php): Paid / Expired / Due. */
export function invoiceRowState(
	inv: Pick<InvoiceDoc, "status" | "issuedAt">,
	now = Date.now()
): "paid" | "expired" | "due" {
	if (inv.status === "paid" || inv.status === "pending_setup") {
		return "paid";
	}
	if (
		inv.status === "expired" ||
		inv.status === "cancelled" ||
		now > inv.issuedAt.getTime() + INVOICE_WINDOW_MS
	) {
		return "expired";
	}
	return "due";
}

export const toInvoiceRow = (i: InvoiceDoc) => ({
	description: i.description,
	id: String(i._id),
	issuedAt: i.issuedAt,
	itemId: i.itemId,
	number: i.number,
	paidAt: i.paidAt ?? null,
	priceCents: i.priceCents,
	qty: i.qty,
	state: invoiceRowState(i),
	status: i.status,
	txAmount: i.txAmount ?? "",
	txGateway: i.txGateway ?? "-",
	txId: i.txId ?? "",
});

export interface LiveStatus {
	connecting: number;
	map: string;
	maxPlayers: number;
	online: boolean;
	players: number;
}

/**
 * Live status per server address (legacy: heartbeat_nodes by serverip, then the
 * latest heartbeat_ping within 180 s; now the live document). Fixes the legacy
 * bug where every server showed "Online".
 */
export async function liveStatusFor(
	addresses: string[]
): Promise<Map<string, LiveStatus>> {
	const out = new Map<string, LiveStatus>();
	const wanted = [...new Set(addresses.filter(Boolean))];
	if (wanted.length === 0) {
		return out;
	}
	const servers = await GameServerModel.find(
		{ address: { $in: wanted } },
		{ address: 1 }
	).lean();
	const docs = await loadLive(servers.map((g) => g._id));
	const now = new Date();
	for (const g of servers) {
		const ping = docs.get(String(g._id));
		const online = Boolean(ping && isLive(ping, now));
		out.set(g.address, {
			connecting: online ? (ping?.connecting ?? 0) : 0,
			map: online ? (ping?.map ?? "") : "",
			maxPlayers: ping?.slots ?? 0,
			online,
			players: online ? (ping?.players ?? 0) : 0,
		});
	}
	return out;
}

export const assertMaster = (actor: Actor) => {
	if (!isMaster(actor.role)) {
		throw supportForbidden();
	}
};

/* ------------------------- admin: edit server ------------------------------ */

/** _edit_server.php "Next Billing Cycle" increments (seconds) per plan. */
export const BILLING_CYCLE_SECONDS: Record<StartupPlan, number> = {
	Annually: 31_556_952,
	Biannually: 15_778_476,
	Monthly: 2_629_746,
};
