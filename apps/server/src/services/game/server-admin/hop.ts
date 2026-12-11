// server-admin: the in-game server hop list (`GET /servers/hop`) and a
// present player's favourite servers (`GET /players/:id/favorite-servers`).
// Replaces the community serverhop plugin's hand-written configs/serverhop.cfg
// and its A2S queries: the list is built from the website's live server views
// (services/servers/live.ts `getServerViews`, read only), so it follows the
// heartbeat (and later the server-status live documents) without a config.
import { MAX_FAVORITE_SERVERS } from "@hype/contracts/push";
import {
	FavoriteServerModel,
	GAME_SERVER_REGIONS,
	GameServerModel,
	UserModel,
} from "@hype/db";
import type {
	HopGroup,
	HopPartner,
	HopServer,
	ServerHopResponse,
} from "@hype/game-contract";
import { HOP_NAME_MAX } from "@hype/game-contract";

import {
	CONNECT_TARGET_RE,
	connectTarget,
	REGION_TITLES,
} from "../../servers/format";
import type { ServerView } from "../../servers/live";
import { getServerViews } from "../../servers/live";
import { serverModes } from "./hop-modes";
import { hopPartners } from "./hop-partners";

/** Display name: the cleaned hostname, else a display alias, else `Server #<id>`. */
function nameOf(view: ServerView): string {
	const hostname = view.state?.hostname ?? "";
	const alias = CONNECT_TARGET_RE.test(view.alias) ? "" : view.alias.trim();
	const name = hostname || alias || `Server #${view.id}`;
	return name.slice(0, HOP_NAME_MAX);
}

/** One hop row of a server view; `callerId` marks the calling server. */
export function toHopServer(view: ServerView, callerId: string): HopServer {
	const { state } = view;
	const players = state?.players ?? 0;
	const slots = state?.slots ?? 0;
	const free = Math.max(0, slots - players - (state?.connecting ?? 0));
	return {
		address: connectTarget(view),
		bots: state?.bots ?? 0,
		country: view.countryId,
		free,
		full: Boolean(state) && free === 0,
		here: view.serverId === callerId,
		id: view.serverId,
		locked: state?.locked ?? false,
		map: state?.mapName ?? "",
		modes: serverModes(view.tags, state?.map ?? ""),
		name: nameOf(view),
		online: Boolean(state),
		players,
		region: view.region,
		regionName: REGION_TITLES[view.region] ?? view.region,
		slots,
	};
}

/** Online, open, a free slot, and not the server the player is on. */
export const isJoinable = (s: HopServer): boolean =>
	s.online && !s.locked && !s.full && !s.here;

/** 0 joinable, 1 the caller, 2 full or locked, 3 offline. */
function tier(s: HopServer): number {
	if (isJoinable(s)) {
		return 0;
	}
	if (s.here) {
		return 1;
	}
	return s.online ? 2 : 3;
}

/** Recommendation order (see `ServerHopResponse`). */
export function compareHop(
	a: HopServer,
	b: HopServer,
	region: string | null
): number {
	const sameRegion = (s: HopServer) => (s.region === region ? 0 : 1);
	return (
		tier(a) - tier(b) ||
		sameRegion(a) - sameRegion(b) ||
		b.players - a.players ||
		b.free - a.free ||
		a.name.localeCompare(b.name) ||
		a.id.localeCompare(b.id)
	);
}

/** The busiest joinable server with players (ties: the caller's region, more free slots). */
export function pickAdvert(
	servers: readonly HopServer[],
	region: string | null
): string | null {
	const candidates = servers.filter((s) => isJoinable(s) && s.players > 0);
	candidates.sort(
		(a, b) =>
			b.players - a.players ||
			(a.region === region ? 0 : 1) - (b.region === region ? 0 : 1) ||
			b.free - a.free ||
			a.name.localeCompare(b.name)
	);
	return candidates[0]?.id ?? null;
}

function bump(
	groups: Map<string, HopGroup>,
	key: string,
	name: string,
	add: { players: number; servers: number }
): void {
	const group = groups.get(key) ?? { key, name, players: 0, servers: 0 };
	group.players += add.players;
	group.servers += add.servers;
	groups.set(key, group);
}

/** Regions with servers online: the caller's first, then the browser order, then the rest by id. */
export function regionGroups(
	servers: readonly HopServer[],
	region: string | null
): HopGroup[] {
	const groups = new Map<string, HopGroup>();
	for (const s of servers) {
		if (s.online) {
			bump(groups, s.region, s.regionName, { players: s.players, servers: 1 });
		}
	}
	const order = (key: string) => {
		if (key === region) {
			return -1;
		}
		const at = (GAME_SERVER_REGIONS as readonly string[]).indexOf(key);
		return at === -1 ? GAME_SERVER_REGIONS.length : at;
	};
	return [...groups.values()].sort(
		(a, b) => order(a.key) - order(b.key) || a.key.localeCompare(b.key)
	);
}

/**
 * Modes with servers online, most players first, then by name. A partner's
 * mode is always listed (it adds its players, not a server), so By mode >
 * Mann vs. Machine exists even with no Titan MvM server online.
 */
export function modeGroups(
	servers: readonly HopServer[],
	partners: readonly HopPartner[] = []
): HopGroup[] {
	const groups = new Map<string, HopGroup>();
	for (const s of servers) {
		if (s.online) {
			for (const mode of s.modes) {
				bump(groups, mode, mode, { players: s.players, servers: 1 });
			}
		}
	}
	for (const p of partners) {
		bump(groups, p.mode, p.mode, { players: p.players, servers: 0 });
	}
	return [...groups.values()].sort(
		(a, b) => b.players - a.players || a.name.localeCompare(b.name)
	);
}

/** The hop list as seen by `callerId` (pure: views and partners in, response out). */
export function buildHopList(
	views: readonly ServerView[],
	callerId: string,
	partners: readonly HopPartner[] = []
): ServerHopResponse {
	const rows = views.map((v) => toHopServer(v, callerId));
	const here = rows.find((s) => s.here) ?? null;
	const region = here?.region ?? null;
	rows.sort((a, b) => compareHop(a, b, region));
	return {
		advert: pickAdvert(rows, region),
		here: here?.id ?? null,
		modes: modeGroups(rows, partners),
		partners: [...partners],
		regions: regionGroups(rows, region),
		servers: rows,
	};
}

/** `GET /servers/hop` for the calling server (no player lists are loaded). */
export async function serverHopList(
	callerId: string,
	now = Date.now()
): Promise<ServerHopResponse> {
	const [{ views }, partners] = await Promise.all([
		getServerViews(now, false),
		hopPartners(now),
	]);
	return buildHopList(views, callerId, partners);
}

/**
 * Website favourites of a player (newest first), enabled servers only, like
 * `GET /api/servers/favorites`. Empty for a player without an account.
 */
export async function favoriteServerIds(steamId: string): Promise<string[]> {
	const user = await UserModel.findOne({ steamId }).select({ _id: 1 }).lean();
	if (!user) {
		return [];
	}
	const favorites = await FavoriteServerModel.find({ userId: user._id })
		.sort({ createdAt: -1, _id: -1 })
		.limit(MAX_FAVORITE_SERVERS)
		.select({ serverId: 1 })
		.lean();
	const enabled = await GameServerModel.find({
		_id: { $in: favorites.map((f) => f.serverId) },
		enabled: true,
	})
		.select({ _id: 1 })
		.lean();
	const enabledIds = new Set(enabled.map((s) => String(s._id)));
	return favorites
		.map((f) => String(f.serverId))
		.filter((id) => enabledIds.has(id));
}
