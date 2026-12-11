// Explicit wire DTOs for the servers package (`id`, never `__v`, no lean
// documents spread into JSON). `_id` is sent as a deprecated alias of `id`
// until 2027-01-31 (90-day window for store-distributed clients).
import type {
	StaffCommand,
	StaffMap,
	StaffMapRequest,
} from "@hype/contracts/staff-maps-commands";
import type { mongoose } from "@hype/db";

import { isoOrNull as iso } from "./format";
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
	endsAt: iso(n.endsAt),
	link: n.link ?? "",
	startsAt: iso(n.startsAt),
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
	addedAt: iso(m.addedAt),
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
	addedAt: iso(m.addedAt),
	id: String(m._id),
	map: m.map,
	thumbnailUrl: m.thumbnailUrl ?? "",
});

export interface StaffMapRequestPeople {
	requester: StaffMapRequest["requester"];
	reviewer: StaffMapRequest["reviewer"];
}

/** Staff view of a map request, with the requester and the reviewer resolved. */
export const toStaffMapRequestDto = (
	r: MapRequestDoc,
	{ requester, reviewer }: StaffMapRequestPeople
): StaffMapRequest => ({
	createdAt: iso(r.createdAt),
	id: String(r._id),
	link: r.link ?? "",
	mapName: r.mapName,
	reason: r.reason,
	requester,
	reviewedAt: iso(r.reviewedAt),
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
	>
) => ({
	...ids(r),
	createdAt: iso(r.createdAt),
	link: r.link ?? "",
	mapName: r.mapName,
	reason: r.reason,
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
	createdAt: iso(c.createdAt),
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
	createdAt: iso(s.createdAt),
	enabled: s.enabled !== false,
	featured: Boolean(s.featured),
	flagId: s.flagId ?? "",
	hasToken: Boolean(s.apiKeyHash),
	host: s.host ?? "",
	label: serverLabel(s),
	lastHeartbeatAt: iso(s.lastHeartbeatAt),
	legacyId: s.legacyId ?? null,
	locked: Boolean(s.locked),
	nodeId: s.nodeId ?? "",
	pingUrl: s.pingUrl ?? "",
	region: s.region ?? "",
	suspendedAt: iso(s.suspendedAt),
	suspendReason: s.suspendReason ?? "",
	tags: s.tags ?? [],
	trust: s.trust ?? "community",
	updatedAt: iso(s.updatedAt),
});
