// The staff console's one search (#1126, GET /api/admin/search): one query
// over players, their orders, items, game servers, support tickets, reports,
// bug reports, staff applications, sponsorship requests, server orders,
// Titanium requests, map requests, ban appeals, ban reviews and invoices. The
// player lookup is the staff player search (names, every SteamID format, Steam
// profile links), and
// its players also find their own tickets, reviews and orders. Each group runs
// only for a role that may open its pages, so a moderator never gets an
// admin's results.
import { hasRole, type Role } from "@hype/auth/role-rank";
import { REPORTS_PATH } from "@hype/contracts/admin-reports";
import {
	ADMIN_SEARCH_GROUP_LIMIT,
	ADMIN_SEARCH_KINDS,
	ADMIN_SEARCH_TITLES,
	type AdminSearchHit,
	type AdminSearchKind,
	type AdminSearchResult,
	adminServerAnchor,
	recordNumberOf,
} from "@hype/contracts/admin-search";
import { SPONSORSHIP_TICKET_CATEGORY } from "@hype/contracts/admin-sponsorships";
import { BAN_APPEAL_STATUS_TEXT } from "@hype/contracts/ban-appeal";
import { BUG_REPORTS_PATH } from "@hype/contracts/bug-reports";
import { itemImageUrl } from "@hype/contracts/items";
import { cleanServerName } from "@hype/contracts/server-name";
import {
	BanAppealModel,
	BanReviewModel,
	cleanItemName,
	GameServerModel,
	itemSearchFilter,
	mongoose,
	StartupInvoiceModel,
	StoreItemModel,
	TICKET_STATUS_LABELS,
	type TicketStatus,
} from "@hype/db";
import { escapeRegex } from "@hype/db/lib/text";

import { SEARCH_MAX_TIME_MS } from "../core/text-search";
import { serverRegion } from "../servers/format";
import { liveRows } from "../servers/live-state/read";
import { adminAppealHref } from "../support/ban-appeal-store";
import { CASE_STORES, type CaseStore, REAL_TICKET } from "../support/cases";
import {
	APPLICATION_CATEGORIES,
	MAP_REQUEST_CATEGORIES,
	ORDER_CATEGORIES,
	TITANIUM_CATEGORY,
} from "../support/categories";
import { staffMatches } from "./user-picker";
import type { UserRow } from "./users";

type ObjectId = mongoose.Types.ObjectId;

/** The lowest role that sees each group (the role its pages need). */
export const ADMIN_SEARCH_ROLES: Record<AdminSearchKind, Role> = {
	appeals: "mod",
	applications: "mod",
	invoices: "root",
	issues: "mod",
	items: "admin",
	mapRequests: "mod",
	orders: "admin",
	players: "mod",
	reports: "mod",
	reviews: "mod",
	serverOrders: "mod",
	servers: "admin",
	sponsorships: "mod",
	tickets: "mod",
	titanium: "mod",
};

const LIMIT = ADMIN_SEARCH_GROUP_LIMIT;
const playerHref = (id: string) => `/admin/users/${id}`;

/** A case-insensitive "contains" on a short free-text field. */
const contains = (q: string) => ({ $options: "i", $regex: escapeRegex(q) });

async function findPlayers(q: string): Promise<UserRow[]> {
	return (await staffMatches(q, LIMIT)).slice(0, LIMIT);
}

const playerHits = (players: UserRow[]): AdminSearchHit[] =>
	players.map((p) => ({
		href: playerHref(p.id),
		id: p.id,
		...(p.avatar ? { image: p.avatar } : {}),
		steamId: p.steamId,
		sub: p.banned ? `${p.steamId} · banned` : p.steamId,
		title: p.name || p.steamId,
	}));

const orderHits = (players: UserRow[]): AdminSearchHit[] =>
	players.map((p) => ({
		href: `/admin/commerce/orders/${p.id}`,
		id: `orders-${p.id}`,
		...(p.avatar ? { image: p.avatar } : {}),
		steamId: p.steamId,
		sub: "Store orders, deliveries and refunds",
		title: `Orders of ${p.name || p.steamId}`,
	}));

async function searchItems(q: string): Promise<AdminSearchHit[]> {
	const items = await StoreItemModel.find(itemSearchFilter(q))
		.select({ image: 1, name: 1, quality: 1, type: 1 })
		.limit(LIMIT)
		.maxTimeMS(SEARCH_MAX_TIME_MS)
		.lean();
	return items.map((item) => ({
		href: `/admin/items/${String(item._id)}`,
		id: String(item._id),
		...(item.image ? { image: itemImageUrl(item.image) } : {}),
		sub: [item.quality, item.type].filter(Boolean).join(" · "),
		title: cleanItemName(item.name),
	}));
}

/** Every registered server (on or off), matched on its address, alias, host or live name. */
async function searchServers(q: string): Promise<AdminSearchHit[]> {
	const servers = await GameServerModel.find({})
		.select({
			address: 1,
			alias: 1,
			countryId: 1,
			enabled: 1,
			host: 1,
			nodeId: 1,
			region: 1,
		})
		.lean();
	const pings = await liveRows(
		new Date(),
		servers.map((s) => s._id)
	);
	const names = new Map(pings.map((p) => [String(p.serverId), p.hostname]));
	const needle = q.toLowerCase();
	return servers
		.map((s) => ({ name: cleanServerName(names.get(String(s._id)) ?? ""), s }))
		.filter(({ name, s }) =>
			[name, s.address, s.alias, s.host, s.nodeId, serverRegion(s), s.countryId]
				.join("\n")
				.toLowerCase()
				.includes(needle)
		)
		.slice(0, LIMIT)
		.map(({ name, s }) => ({
			href: `/admin/servers#${adminServerAnchor(String(s._id))}`,
			id: String(s._id),
			sub: [s.address, serverRegion(s), s.enabled ? null : "hidden"]
				.filter(Boolean)
				.join(" · "),
			title: name || s.alias || s.address,
		}));
}

const TICKETS_PATH = "/admin/support/tickets/";

interface CaseSlice {
	href: string;
	/** Categories still found in the old tickets when they have no copy yet. */
	old?: readonly string[];
	store: CaseStore;
	where: Record<string, unknown>;
}

/**
 * Records with a number, a subject and a conversation: player and content
 * reports, bug reports, applications, sponsorship requests, server orders,
 * Titanium requests, map requests and support tickets, each from their own
 * collection (#1629). The old ticket copies of records that moved out are not
 * found. A hit with TICKETS_PATH goes through the ticket page, which sends
 * staff on to the record's own page (../support/ticket-section.ts).
 */
const CASE_SLICES = {
	applications: {
		href: TICKETS_PATH,
		old: APPLICATION_CATEGORIES,
		store: CASE_STORES.application,
		where: {},
	},
	issues: { href: `${BUG_REPORTS_PATH}/`, store: CASE_STORES.bug, where: {} },
	mapRequests: {
		href: TICKETS_PATH,
		old: MAP_REQUEST_CATEGORIES,
		store: CASE_STORES["map-request"],
		where: {},
	},
	reports: { href: `${REPORTS_PATH}/`, store: CASE_STORES.report, where: {} },
	serverOrders: {
		href: TICKETS_PATH,
		old: ORDER_CATEGORIES,
		store: CASE_STORES.order,
		where: {},
	},
	sponsorships: {
		href: TICKETS_PATH,
		old: [SPONSORSHIP_TICKET_CATEGORY],
		store: CASE_STORES.sponsorship,
		where: {},
	},
	tickets: {
		href: TICKETS_PATH,
		store: CASE_STORES.ticket,
		where: REAL_TICKET,
	},
	titanium: {
		href: TICKETS_PATH,
		old: [TITANIUM_CATEGORY],
		store: CASE_STORES.titanium,
		where: {},
	},
} satisfies Record<string, CaseSlice>;

const ticketStatus = (status: number): string =>
	TICKET_STATUS_LABELS[status as TicketStatus] ?? "Ticket";

/** Records of one kind by number, by subject, or of the players found. */
async function searchCases(
	slice: keyof typeof CASE_SLICES,
	q: string,
	userIds: ObjectId[]
): Promise<AdminSearchHit[]> {
	const { href, old, store, where }: CaseSlice = CASE_SLICES[slice];
	const n = recordNumberOf(q);
	const numbers: Record<string, number>[] = [];
	if (n !== null) {
		numbers.push({ number: n });
		if (slice === "issues") {
			numbers.push({ "github.issue": n });
		}
	}
	const read = ({ records }: CaseStore, own: Record<string, unknown>) =>
		records
			.find({
				...own,
				$or: [
					...numbers,
					{ subject: contains(q) },
					...(userIds.length > 0 ? [{ userId: { $in: userIds } }] : []),
				],
			})
			.sort({ number: -1 })
			.select({
				category: 1,
				"github.issue": 1,
				number: 1,
				status: 1,
				subject: 1,
			})
			.limit(LIMIT)
			.maxTimeMS(SEARCH_MAX_TIME_MS)
			.lean();
	const [rows, oldRows] = await Promise.all([
		read(store, where),
		old ? read(CASE_STORES.ticket, { category: { $in: [...old] } }) : [],
	]);
	// A copy keeps the number of its ticket and wins over it.
	const byNumber = new Map([...oldRows, ...rows].map((t) => [t.number, t]));
	const found = [...byNumber.values()]
		.sort((a, b) => b.number - a.number)
		.slice(0, LIMIT);
	return found.map((t) => ({
		href: `${href}${t.number}`,
		id: String(t._id),
		sub: [
			`#${t.number}`,
			t.github?.issue ? `GitHub #${t.github.issue}` : null,
			slice === "issues" || slice === "reports" ? t.category : null,
			ticketStatus(t.status),
		]
			.filter(Boolean)
			.join(" · "),
		title: t.subject,
	}));
}

/** Ban appeals by number, by the name at the time, or of the players found. */
async function searchAppeals(
	q: string,
	userIds: ObjectId[]
): Promise<AdminSearchHit[]> {
	const n = recordNumberOf(q);
	const appeals = await BanAppealModel.find({
		$or: [
			{ playerName: contains(q) },
			...(n === null ? [] : [{ number: n }]),
			...(userIds.length > 0 ? [{ userId: { $in: userIds } }] : []),
		],
	})
		.sort({ createdAt: -1 })
		.select({ number: 1, playerName: 1, status: 1, steamId: 1 })
		.limit(LIMIT)
		.maxTimeMS(SEARCH_MAX_TIME_MS)
		.lean();
	return appeals.map((a) => ({
		href: adminAppealHref(a.number),
		id: String(a._id),
		sub: `#${a.number} · ${BAN_APPEAL_STATUS_TEXT[a.status]}`,
		title: a.playerName || a.steamId || "Ban appeal",
	}));
}

/** Ban reviews of the players found, by name at the time, or an appeal number. */
async function searchReviews(
	q: string,
	userIds: ObjectId[]
): Promise<AdminSearchHit[]> {
	const n = recordNumberOf(q);
	const reviews = await BanReviewModel.find({
		$or: [
			{ playerName: contains(q) },
			...(n === null ? [] : [{ ticketNumber: n }]),
			...(userIds.length > 0 ? [{ userId: { $in: userIds } }] : []),
		],
	})
		.sort({ openedAt: -1 })
		.select({ banReason: 1, kind: 1, playerName: 1, status: 1, steamId: 1 })
		.limit(LIMIT)
		.maxTimeMS(SEARCH_MAX_TIME_MS)
		.lean();
	return reviews.map((r) => ({
		href: `/admin/ban-reviews/${String(r._id)}`,
		id: String(r._id),
		sub: [r.status === "open" ? "Open" : "Closed", r.kind, r.banReason]
			.filter(Boolean)
			.join(" · "),
		title: r.playerName || r.steamId || "Ban review",
	}));
}

/** Invoices by number, or of the players found. */
async function searchInvoices(
	q: string,
	userIds: ObjectId[]
): Promise<AdminSearchHit[]> {
	const n = recordNumberOf(q);
	if (n === null && userIds.length === 0) {
		return [];
	}
	const invoices = await StartupInvoiceModel.find({
		$or: [
			...(n === null ? [] : [{ number: n }]),
			...(userIds.length > 0 ? [{ userId: { $in: userIds } }] : []),
		],
	})
		.sort({ number: -1 })
		.select({ description: 1, number: 1, status: 1 })
		.limit(LIMIT)
		.maxTimeMS(SEARCH_MAX_TIME_MS)
		.lean();
	return invoices.map((i) => ({
		href: `/admin/support/invoices/${i.number}`,
		id: String(i._id),
		sub: `#${i.number} · ${i.status.replaceAll("_", " ")}`,
		title: i.description,
	}));
}

/**
 * Runs every group the role may see. A group that fails or runs out of
 * time comes back empty; the others still show.
 */
export async function adminSearch(
	q: string,
	role: string | null | undefined
): Promise<AdminSearchResult> {
	const may = (kind: AdminSearchKind) =>
		hasRole(role, ADMIN_SEARCH_ROLES[kind]);
	const players = may("players") ? await findPlayers(q).catch(() => []) : [];
	const userIds = players.map((p) => new mongoose.Types.ObjectId(p.id));
	const runs: Record<AdminSearchKind, () => Promise<AdminSearchHit[]>> = {
		appeals: () => searchAppeals(q, userIds),
		applications: () => searchCases("applications", q, userIds),
		invoices: () => searchInvoices(q, userIds),
		issues: () => searchCases("issues", q, userIds),
		items: () => searchItems(q),
		mapRequests: () => searchCases("mapRequests", q, userIds),
		orders: async () => orderHits(players),
		players: async () => playerHits(players),
		reports: () => searchCases("reports", q, userIds),
		reviews: () => searchReviews(q, userIds),
		serverOrders: () => searchCases("serverOrders", q, userIds),
		servers: () => searchServers(q),
		sponsorships: () => searchCases("sponsorships", q, userIds),
		tickets: () => searchCases("tickets", q, userIds),
		titanium: () => searchCases("titanium", q, userIds),
	};
	const kinds = ADMIN_SEARCH_KINDS.filter(may);
	const settled = await Promise.allSettled(kinds.map((kind) => runs[kind]()));
	return {
		groups: kinds.flatMap((kind, i) => {
			const result = settled[i];
			const items = result?.status === "fulfilled" ? result.value : [];
			return items.length > 0
				? [{ items, kind, title: ADMIN_SEARCH_TITLES[kind] }]
				: [];
		}),
		q,
	};
}
