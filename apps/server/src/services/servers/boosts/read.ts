// What the site shows of server boosts (titantf/titan#429): the mark on the
// server list and the server page, the Boosts page, and a member's own two.
import {
	type BoostedServer,
	type BoostServer,
	boostFreeAt,
	boostXpEndsAt,
	type MyServerBoost,
	type MyServerBoosts,
	SERVER_BOOST_SLOTS,
	type ServerBoostList,
	type ServerBoostMark,
	type ServerBoostPlayer,
	serverBoostLevel,
	serverBoostMode,
} from "@hype/contracts/server-boosts-rules";
import {
	GameServerModel,
	type mongoose,
	ProfileModel,
	ServerBoostModel,
} from "@hype/db";

import { isPlusActive } from "../../core/badges";
import {
	type AuthorSummary,
	loadAuthors,
	unknownAuthor,
} from "../../social/authors";
import { cached } from "../../stats/cache";
import { cleanHostname, serverRegion } from "../format";
import { isLive, pollerActive } from "../live-state/state";
import { loadLive } from "../live-state/store";
import type { LiveState } from "../live-state/types";
import { LISTED_SERVERS } from "../servers-live";
import { type CountingBoost, countingBoosts } from "./active";

type ObjectId = mongoose.Types.ObjectId;

/** The cached answer of the Boosts page; a change forgets it (./write). */
export const BOOSTED_SERVERS_KEY = "servers:boosts";
const BOOSTED_SERVERS_TTL_MS = 5000;

interface NamedNode {
	_id: ObjectId;
	address: string;
	alias?: string | null;
	countryId?: string | null;
	region?: string | null;
	tags?: string[] | null;
}

function byServer(
	boosts: readonly CountingBoost[]
): Map<string, CountingBoost[]> {
	const out = new Map<string, CountingBoost[]>();
	for (const boost of boosts) {
		const list = out.get(boost.serverId) ?? [];
		list.push(boost);
		out.set(boost.serverId, list);
	}
	return out;
}

const playerOf = (
	authors: ReadonlyMap<string, AuthorSummary>,
	userId: string
): ServerBoostPlayer => authors.get(userId) ?? unknownAuthor(userId);

const xpEndOf = (boosts: readonly CountingBoost[], now: Date): string | null =>
	boostXpEndsAt(
		boosts.map((boost) => boost.placedAt),
		now
	)?.toISOString() ?? null;

/** The boosts of each boosted server, keyed by GameServer id string. */
export async function listedServerBoosts(
	serverIds: readonly ObjectId[],
	now: Date
): Promise<Map<string, ServerBoostMark>> {
	const boosts = await countingBoosts(serverIds, now);
	if (boosts.length === 0) {
		return new Map();
	}
	const [authors, nodes, docs] = await Promise.all([
		loadAuthors(boosts.map((boost) => boost.userId)),
		GameServerModel.find({ _id: { $in: [...serverIds] } })
			.select({ tags: 1 })
			.lean(),
		loadLive([...serverIds]),
	]);
	const tags = new Map(nodes.map((node) => [String(node._id), node.tags]));
	const out = new Map<string, ServerBoostMark>();
	for (const [serverId, list] of byServer(boosts)) {
		const members = [...new Set(list.map((boost) => boost.userId))];
		out.set(serverId, {
			boosts: list.length,
			level: serverBoostLevel(list.length),
			mode: serverBoostMode(
				docs.get(serverId)?.map ?? "",
				tags.get(serverId) ?? []
			),
			players: members.map((userId) => playerOf(authors, userId)),
			xpEndsAt: xpEndOf(list, now),
		});
	}
	return out;
}

/** What players see as the server's name, up or down. */
const nameOf = (node: NamedNode, live: LiveState | undefined): string =>
	cleanHostname(live?.hostname ?? "") ||
	cleanHostname(node.alias ?? "") ||
	node.address;

const listedNodes = () =>
	GameServerModel.find(LISTED_SERVERS)
		.select({ address: 1, alias: 1, countryId: 1, region: 1, tags: 1 })
		.lean<NamedNode[]>();

/** By name, then by place: two servers can share a name. */
const byName = (
	a: Pick<BoostServer, "name" | "region">,
	b: Pick<BoostServer, "name" | "region">
): number => a.name.localeCompare(b.name) || a.region.localeCompare(b.region);

const USUAL_PORT = /:27015$/u;

/** Two with one name in one place: their address says which is which. */
const toldApart = (
	servers: readonly BoostServer[],
	addresses: ReadonlyMap<string, string>
): BoostServer[] =>
	servers.map((server) => {
		const twin = servers.some(
			(other) => other.id !== server.id && byName(other, server) === 0
		);
		const address = addresses.get(server.id)?.replace(USUAL_PORT, "");
		return twin ? { ...server, name: `${server.name} (${address})` } : server;
	});

/** Extra XP first, then the most boosts, then the name. */
const byBoost = (a: BoostedServer, b: BoostedServer): number =>
	Number(b.xpEndsAt !== null) - Number(a.xpEndsAt !== null) ||
	b.boosts.length - a.boosts.length ||
	byName(a, b);

/** Every boosted server with who boosts it (the Boosts page). */
export async function boostedServers(
	now = new Date()
): Promise<ServerBoostList> {
	const nodes = await listedNodes();
	const boosts = await countingBoosts(
		nodes.map((node) => node._id),
		now
	);
	const grouped = byServer(boosts);
	const boosted = nodes.filter((node) => grouped.has(String(node._id)));
	const [authors, docs] = await Promise.all([
		loadAuthors(boosts.map((boost) => boost.userId)),
		loadLive(nodes.map((node) => node._id)),
	]);
	const servers = boosted.map((node): BoostedServer => {
		const serverId = String(node._id);
		const list = grouped.get(serverId) ?? [];
		const doc = docs.get(serverId);
		const live = doc && isLive(doc, now) ? doc : null;
		return {
			boosts: list.map((boost) => ({
				id: boost.id,
				placedAt: boost.placedAt.toISOString(),
				player: playerOf(authors, boost.userId),
			})),
			level: serverBoostLevel(list.length),
			map: live?.map ?? "",
			mode: serverBoostMode(live?.map ?? "", node.tags ?? []),
			name: nameOf(node, doc),
			players: live?.players ?? null,
			region: serverRegion(node),
			serverId,
			slots: live?.slots ?? 0,
			xpEndsAt: xpEndOf(list, now),
		};
	});
	// The rule of the server list (../live.ts).
	const statusKnown =
		nodes.length === 0 ||
		[...docs.values()].some(
			(doc) => isLive(doc, now) || pollerActive(doc, now)
		);
	return { servers: servers.sort(byBoost), statusKnown };
}

/** `boostedServers`, read once in 5 seconds however many look at the page. */
export const boostedServersNow = (): Promise<ServerBoostList> =>
	cached(BOOSTED_SERVERS_KEY, BOOSTED_SERVERS_TTL_MS, () => boostedServers());

/** The member's own boosts and the servers they can put them on. */
export async function myServerBoosts(
	userId: ObjectId,
	now = new Date()
): Promise<MyServerBoosts> {
	const [profile, rows, nodes] = await Promise.all([
		ProfileModel.findOne({ userId }).select({ plusUntil: 1 }).lean(),
		ServerBoostModel.find({ userId }).lean(),
		listedNodes(),
	]);
	const docs = await loadLive(nodes.map((node) => node._id));
	const named = nodes.map((node): BoostServer => {
		const id = String(node._id);
		const doc = docs.get(id);
		return {
			id,
			name: nameOf(node, doc),
			online: doc ? isLive(doc, now) : false,
			region: serverRegion(node),
		};
	});
	const servers = toldApart(
		named,
		new Map(nodes.map((node) => [String(node._id), node.address]))
	).sort((a, b) => Number(b.online) - Number(a.online) || byName(a, b));
	const serverById = new Map(servers.map((server) => [server.id, server]));
	const boosts = Array.from(
		{ length: SERVER_BOOST_SLOTS },
		(_, index): MyServerBoost => {
			const slot = index + 1;
			const row = rows.find((r) => r.slot === slot);
			if (!row) {
				return { freeAt: null, placedAt: null, server: null, slot };
			}
			const server = serverById.get(String(row.serverId)) ?? null;
			const freeAt = boostFreeAt(row.placedAt);
			// Its server is gone or hidden: the boost is free at once.
			const lost = Boolean(row.serverId) && server === null;
			return {
				freeAt: lost || freeAt <= now ? null : freeAt.toISOString(),
				placedAt: row.placedAt.toISOString(),
				server,
				slot,
			};
		}
	);
	return { boosts, plus: isPlusActive(profile?.plusUntil, now), servers };
}
