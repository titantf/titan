// Live server views from the live documents (./live-state: A2S poller +
// plugin events; legacy load_servers.php, load_topservers.php,
// load_playercount.php). Charts: ./stats.

import { pingTarget } from "@hype/contracts/servers";
import {
	GameServerModel,
	HEARTBEAT_TF2_CLASSES,
	type mongoose,
	ProfileModel,
	UserModel,
} from "@hype/db";
import { isoOrNull } from "@hype/db/lib/created-at";
import { hasPlus } from "../core/badges";
import { countryCodeOf } from "./countries";
import {
	calculateLevel,
	cleanHostname,
	connectTarget,
	isSeeding,
	prettyMapName,
	prettyMissionName,
	serverRegion,
	teamName,
} from "./format";
import { type DailyRaidInfo, getDailyRaid } from "./integrations";
import { type LiveRow, liveRows, liveRowsOf } from "./live-state/read";
import { pollerActive } from "./live-state/state";
import { loadLive } from "./live-state/store";
import type { LiveState } from "./live-state/types";
import { LISTED_SERVERS } from "./servers-live";

type ObjectId = mongoose.Types.ObjectId;

export interface ServerNode {
	_id: ObjectId;
	address: string;
	alias: string;
	countryId: string;
	featured: boolean;
	flagId: string;
	host: string;
	/** Old rows only (before server_live); the live document wins. */
	lastHeartbeatAt?: Date | null;
	legacyId?: number | string | null;
	locked: boolean;
	nodeId: string;
	pingUrl?: string | null;
	region: string;
	tags: string[];
}

/** A live server row (was the latest heartbeat ping; same fields). */
export type PingDoc = LiveRow;

export interface LivePlayer {
	avatar: string;
	className: string;
	country: string | null;
	level: number;
	name: string;
	plus: boolean;
	profileId: string | null;
	sessionMinutes: number;
	steamId: string;
	team: "red" | "blu" | "spectator";
}

export interface ServerView {
	address: string;
	alias: string;
	connectUrl: string;
	countryId: string;
	dailyRaid: boolean;
	featured: boolean;
	flagId: string;
	host: string;
	/** Legacy "#<id>" — legacyId when imported, else a short ObjectId suffix. */
	id: string;
	/** Last proof of life: A2S answer or plugin event. */
	lastHeartbeatAt: string | null;
	live: boolean;
	nodeId: string;
	/**
	 * https ping point on this server's machine, timed by the player's browser
	 * for their own ping. Empty: no ping shown.
	 */
	pingUrl: string;
	players: LivePlayer[];
	region: string;
	/** Bumped on every visible change of this server (browser push key). */
	revision: number;
	serverId: string;
	/** Null for dead servers (A2S: 3 missed polls in a row). */
	state: {
		bots: number;
		connecting: number;
		currentWave: number;
		gameVersion: string;
		hostname: string;
		hostnameRaw: string;
		locked: boolean;
		map: string;
		mapName: string;
		mission: string;
		missionName: string;
		pingId: string;
		players: number;
		pluginVersion: string;
		seeding: boolean;
		slots: number;
		smVersion: string;
		status: string;
		totalWaves: number;
	} | null;
	tags: string[];
	/** When this server's visible state last changed. */
	updatedAt: string | null;
}

/**
 * Live servers (all, or of `serverIds`) in the legacy browser order:
 * players DESC, connecting DESC, hostname ASC, server id ASC.
 */
export const getLivePings = (
	now = Date.now(),
	serverIds?: ObjectId[]
): Promise<PingDoc[]> => liveRows(new Date(now), serverIds);

/** Public label for a server (legacy numeric id when available). */
export const serverLabel = (s: Pick<ServerNode, "_id" | "legacyId">) =>
	s.legacyId === undefined || s.legacyId === null
		? String(s._id).slice(-4)
		: String(s.legacyId);

/** Listed players with a known profile (legacy joined user ON steamid). */
async function loadPlayers(pings: PingDoc[], now = Date.now()) {
	const rows = pings.flatMap((ping) =>
		ping.playerList
			.filter((p) => p.steamId !== "")
			.map((p) => ({ ...p, pingId: String(ping._id) }))
	);
	const profiles = await ProfileModel.find({
		steamId: { $in: [...new Set(rows.map((r) => r.steamId))] },
	})
		.select("steamId name avatar score country plusUntil userId")
		.lean();
	const users = await UserModel.find({
		_id: { $in: profiles.map((p) => p.userId) },
	})
		.select("role")
		.lean();
	const roleOf = new Map(users.map((u) => [String(u._id), u.role ?? "user"]));
	const byId = new Map(profiles.map((p) => [p.steamId, p]));
	const out = new Map<string, LivePlayer[]>();
	for (const row of rows) {
		const p = byId.get(row.steamId);
		if (!p) {
			continue;
		}
		const role = roleOf.get(String(p.userId)) ?? "user";
		const joined = row.joinedAt ? new Date(row.joinedAt).getTime() : now;
		const list = out.get(row.pingId) ?? [];
		list.push({
			avatar: p.avatar ?? "",
			className: HEARTBEAT_TF2_CLASSES[row.class ?? 0] ?? "scout",
			country: countryCodeOf(p.country),
			level: calculateLevel(p.score ?? 0),
			name: p.name ?? "",
			// Live list: staff count as Titan+ (legacy; core/badges).
			plus: hasPlus(p.plusUntil, role, { now, staffImpliesPlus: true }),
			profileId: String(p._id),
			sessionMinutes: Math.max(0, Math.round((now - joined) / 60_000)),
			steamId: row.steamId,
			team: teamName(row.team ?? 0),
		});
		out.set(row.pingId, list);
	}
	return out;
}

const dailyRaidMatches = (raid: DailyRaidInfo | null, hostname: string) => {
	if (!raid?.gamemode) {
		return false;
	}
	const escaped = raid.gamemode.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	return new RegExp(`\\b${escaped}\\b`, "i").test(hostname);
};

function toView(
	node: ServerNode,
	doc: LiveState | undefined,
	ping: PingDoc | undefined,
	players: LivePlayer[],
	raid: DailyRaidInfo | null
): ServerView {
	const target = connectTarget(node);
	return {
		address: node.address,
		alias: node.alias,
		connectUrl: `steam://connect/${target}`,
		countryId: node.countryId,
		dailyRaid: ping ? dailyRaidMatches(raid, ping.hostname) : false,
		featured: node.featured,
		flagId: node.flagId,
		host: node.host,
		id: serverLabel(node),
		lastHeartbeatAt: isoOrNull(doc?.lastSeenAt ?? node.lastHeartbeatAt),
		live: Boolean(ping),
		nodeId: node.nodeId,
		pingUrl: pingTarget(node.pingUrl) ?? "",
		players,
		region: serverRegion(node),
		revision: doc?.revision ?? 0,
		serverId: String(node._id),
		state: ping
			? {
					bots: ping.bots,
					connecting: ping.connecting,
					currentWave: ping.currentWave,
					gameVersion: ping.gameVersion,
					hostname: cleanHostname(ping.hostname),
					hostnameRaw: ping.hostname,
					locked: ping.locked || node.locked,
					map: ping.map,
					mapName: prettyMapName(ping.map),
					mission: ping.mission,
					missionName: prettyMissionName(ping.mission),
					pingId: String(ping._id),
					players: ping.players,
					pluginVersion: ping.pluginVersion,
					seeding: isSeeding(ping.map, ping.players - ping.bots),
					slots: ping.slots,
					smVersion: ping.smVersion,
					status: ping.status,
					totalWaves: ping.totalWaves,
				}
			: null,
		tags: node.tags,
		updatedAt: isoOrNull(doc?.updatedAt),
	};
}

const NODE_FIELDS =
	"address alias countryId featured flagId host lastHeartbeatAt legacyId locked nodeId pingUrl region tags";

/**
 * All enabled servers joined with their live state (or null when dead).
 * `statusKnown` is false when servers are listed but the status check has not
 * reached any of them lately: a null state then means unknown, not down.
 */
export async function getServerViews(
	now = Date.now(),
	withPlayers = true
): Promise<{
	raid: DailyRaidInfo | null;
	statusKnown: boolean;
	views: ServerView[];
}> {
	const [nodes, raid] = await Promise.all([
		GameServerModel.find(LISTED_SERVERS)
			.select(NODE_FIELDS)
			.lean<ServerNode[]>(),
		getDailyRaid(),
	]);
	const docs = await loadLive(nodes.map((n) => n._id));
	const pings = liveRowsOf(docs.values(), new Date(now));
	const players = withPlayers
		? await loadPlayers(pings, now)
		: new Map<string, LivePlayer[]>();
	const nodeById = new Map(nodes.map((n) => [String(n._id), n]));
	const views: ServerView[] = [];
	const liveIds = new Set<string>();
	for (const ping of pings) {
		const node = nodeById.get(String(ping.serverId));
		if (!node) {
			continue;
		}
		liveIds.add(String(node._id));
		const list = players.get(String(ping._id)) ?? [];
		views.push(toView(node, docs.get(String(node._id)), ping, list, raid));
	}
	for (const node of nodes) {
		if (!liveIds.has(String(node._id))) {
			views.push(toView(node, docs.get(String(node._id)), undefined, [], raid));
		}
	}
	const statusKnown =
		nodes.length === 0 ||
		pings.length > 0 ||
		[...docs.values()].some((doc) => pollerActive(doc, new Date(now)));
	return { raid, statusKnown, views };
}

/* ------------------------------- navbar menu ------------------------------ */

export interface TopServerItem {
	address: string;
	connecting: number;
	connectUrl: string;
	countryId: string;
	flagId: string;
	hostname: string;
	map: string;
	players: number;
	serverId: string;
	slots: number;
}

/**
 * Legacy load_topservers.php: Quick Join = up to 5 servers with
 * players < slots and (players > 0 or connecting > 0); Chill Zone = up to 5
 * servers tagged 'afk'. Join link is steam://connect/<serverip>.
 */
export async function getTopServers(now = Date.now()) {
	const nodes = await GameServerModel.find(LISTED_SERVERS)
		.select(NODE_FIELDS)
		.lean<ServerNode[]>();
	const pings = await getLivePings(
		now,
		nodes.map((n) => n._id)
	);
	const byId = new Map(nodes.map((n) => [String(n._id), n]));
	const items: (TopServerItem & { tags: string[] })[] = [];
	for (const p of pings) {
		const n = byId.get(String(p.serverId));
		if (!n) {
			continue;
		}
		items.push({
			address: n.address,
			connecting: p.connecting,
			connectUrl: `steam://connect/${n.address}`,
			countryId: n.countryId,
			flagId: n.flagId,
			hostname: cleanHostname(p.hostname),
			map: p.map,
			players: p.players,
			serverId: String(n._id),
			slots: p.slots,
			tags: n.tags ?? [],
		});
	}
	const strip = ({
		tags: _tags,
		...rest
	}: TopServerItem & { tags: string[] }) => rest;
	return {
		chillZone: items
			.filter((i) => i.tags.some((t) => t.toLowerCase().includes("afk")))
			.slice(0, 5)
			.map(strip),
		quickJoin: items
			.filter((i) => i.players < i.slots && (i.players > 0 || i.connecting > 0))
			.slice(0, 5)
			.map(strip),
	};
}

/* ------------------------------ player count ------------------------------ */

/** Web users active within 30 min (legacy: lastseen_web within 1800 s). */
export const WEB_ONLINE_SECONDS = 1800;

/** Legacy load_playercount.php: web users (30 min) + Σ(players + connecting). */
export async function getPlayerCount(now = Date.now()) {
	const [web, pings] = await Promise.all([
		ProfileModel.countDocuments({
			lastSeenWebAt: { $gt: new Date(now - WEB_ONLINE_SECONDS * 1000) },
		}),
		getLivePings(now),
	]);
	const ingame = pings.reduce((sum, p) => sum + p.players + p.connecting, 0);
	return { ingame, servers: pings.length, total: web + ingame, web };
}
