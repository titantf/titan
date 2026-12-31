// Explicit wire DTOs for the servers package (`id`, never `__v`, no lean
// documents spread into JSON). `_id` is sent as a deprecated alias of `id`
// until 2027-01-31 (90-day window for store-distributed clients).

import type {
	StaffCommand,
	StaffMap,
	StaffMapRequest,
} from "@hype/contracts/staff-maps-commands";
import type { mongoose } from "@hype/db";
import { isoOrNull } from "@hype/db/lib/created-at";
import { unescapeLegacyQuotes } from "@hype/db/lib/legacy-text";

import { serverLabel } from "./live";

type Id = mongoose.Types.ObjectId | string;

const ids = (doc: { _id: Id }) => {
	const id = String(doc._id);
	return { _id: id, id };
};

export interface ServerNewsDoc {
	_id: Id;
	body?: string | null;
	endsAt: Date;
	link?: string | null;
	startsAt: Date;
	title: string;
}

export const toServerNewsDto = (n: ServerNewsDoc) => ({
	...ids(n),
	body: n.body ?? "",
	endsAt: isoOrNull(n.endsAt),
	link: n.link ?? "",
	startsAt: isoOrNull(n.startsAt),
	title: n.title,
});

export interface ServerCommandDoc {
	_id: Id;
	alias?: string | null;
	category?: string | null;
	command: string;
	description?: string | null;
}

export const toServerCommandDto = (c: ServerCommandDoc) => ({
	...ids(c),
	alias: c.alias ?? "",
	category: c.category ?? "Miscellaneous",
	command: c.command,
	description: c.description ?? "",
});

export interface NewMapDoc {
	_id: Id;
	addedAt?: Date | null;
	map: string;
	thumbnailUrl?: string | null;
}

export const toNewMapDto = (m: NewMapDoc) => ({
	...ids(m),
	addedAt: isoOrNull(m.addedAt),
	map: m.map,
	thumbnailUrl: m.thumbnailUrl ?? "",
});

export interface MapRequestDoc {
	_id: Id;
	createdAt?: Date | null;
	link?: string | null;
	mapName: string;
	reason: string;
	reviewedAt?: Date | null;
	reviewedBy?: Id | null;
	reviewNote?: string | null;
	status: string;
	steamId: string;
	ticketId?: mongoose.Types.ObjectId | null;
	type: string;
	userId: Id;
}

/* Staff console DTOs (`@hype/contracts/staff-maps-commands`): `id` only. */

export const toStaffCommandDto = (c: ServerCommandDoc): StaffCommand => ({
	alias: c.alias ?? "",
	category: c.category ?? "Miscellaneous",
	command: c.command,
	description: c.description ?? "",
	id: String(c._id),
});

export const toStaffMapDto = (m: NewMapDoc): StaffMap => ({
	addedAt: isoOrNull(m.addedAt),
	id: String(m._id),
	map: m.map,
	thumbnailUrl: m.thumbnailUrl ?? "",
});

export interface StaffMapRequestPeople {
	requester: StaffMapRequest["requester"];
	reviewer: StaffMapRequest["reviewer"];
}

/** Its conversation (./map-request-thread.ts); no number: it has none. */
type MapRequestConversation = Pick<StaffMapRequest, "needsReply" | "number">;

/** Staff view of a map request, with its conversation, requester and reviewer resolved. */
export const toStaffMapRequestDto = (
	r: MapRequestDoc,
	{
		needsReply,
		number,
		requester,
		reviewer,
	}: MapRequestConversation & StaffMapRequestPeople
): StaffMapRequest => ({
	createdAt: isoOrNull(r.createdAt),
	id: String(r._id),
	link: r.link ?? "",
	mapName: unescapeLegacyQuotes(r.mapName),
	needsReply,
	number,
	reason: unescapeLegacyQuotes(r.reason),
	requester,
	reviewedAt: isoOrNull(r.reviewedAt),
	reviewer,
	reviewNote: r.reviewNote ?? "",
	status: r.status as StaffMapRequest["status"],
	steamId: r.steamId,
	type: r.type as StaffMapRequest["type"],
});

/** The requester's own view (no reviewer / user ids). */
export const toOwnMapRequestDto = (
	r: Pick<
		MapRequestDoc,
		| "_id"
		| "createdAt"
		| "link"
		| "mapName"
		| "reason"
		| "reviewNote"
		| "status"
		| "type"
	>,
	number: number | null
) => ({
	...ids(r),
	createdAt: isoOrNull(r.createdAt),
	link: r.link ?? "",
	mapName: unescapeLegacyQuotes(r.mapName),
	/** Of its conversation: /tickets/<number>. */
	number,
	reason: unescapeLegacyQuotes(r.reason),
	reviewNote: r.reviewNote ?? "",
	status: r.status,
	type: r.type,
});

export interface ServerConnectDoc {
	_id: Id;
	createdAt?: Date | null;
	ip?: string | null;
	map?: string | null;
	server?: string | null;
	serverId?: Id | null;
	steamId: string;
}

export const toServerConnectDto = (c: ServerConnectDoc) => ({
	...ids(c),
	createdAt: isoOrNull(c.createdAt),
	ip: c.ip ?? "",
	map: c.map ?? "",
	server: c.server ?? "",
	serverId: c.serverId ? String(c.serverId) : null,
	steamId: c.steamId,
});

export interface GameServerDoc {
	_id: mongoose.Types.ObjectId;
	address: string;
	alchemyId?: string | null;
	alias?: string | null;
	apiKeyHash?: string | null;
	countryId?: string | null;
	createdAt?: Date | null;
	enabled?: boolean | null;
	featured?: boolean | null;
	flagId?: string | null;
	host?: string | null;
	lastHeartbeatAt?: Date | null;
	legacyId?: number | string | null;
	locked?: boolean | null;
	nodeId?: string | null;
	pingUrl?: string | null;
	playerAlertAbove?: number | null;
	region?: string | null;
	suspendedAt?: Date | null;
	suspendReason?: string | null;
	tags?: string[] | null;
	trust?: string | null;
	updatedAt?: Date | null;
}

/** Staff registry row: never the token hashes, only whether one is set. */
export const toGameServerDto = (s: GameServerDoc) => ({
	...ids(s),
	address: s.address,
	/** The Alchemy server of this row; null when it is hosted elsewhere. */
	alchemyId: s.alchemyId ?? null,
	alias: s.alias ?? "",
	countryId: s.countryId ?? "",
	createdAt: isoOrNull(s.createdAt),
	enabled: s.enabled !== false,
	featured: Boolean(s.featured),
	flagId: s.flagId ?? "",
	hasToken: Boolean(s.apiKeyHash),
	host: s.host ?? "",
	label: serverLabel(s),
	lastHeartbeatAt: isoOrNull(s.lastHeartbeatAt),
	legacyId: s.legacyId ?? null,
	locked: Boolean(s.locked),
	nodeId: s.nodeId ?? "",
	pingUrl: s.pingUrl ?? "",
	/** Null: the server uses the number of the servers config. */
	playerAlertAbove: s.playerAlertAbove ?? null,
	region: s.region ?? "",
	suspendedAt: isoOrNull(s.suspendedAt),
	suspendReason: s.suspendReason ?? "",
	tags: s.tags ?? [],
	trust: s.trust ?? "community",
	updatedAt: isoOrNull(s.updatedAt),
});
