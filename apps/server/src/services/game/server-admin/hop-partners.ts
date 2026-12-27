// server-admin: partner networks in the in-game hop menu. Titan runs its own
// Mann vs. Machine servers; `!hop` also lists our sister community Renown
// (renown.tf) at the bottom of the top menu and under By mode > Mann vs.
// Machine.
//
// HOP_PARTNERS is the one place to change: name, menu row, panel text, mode,
// website and the partner's public server feed. The plugin only shows what
// `GET /servers/hop` returns, so a change here needs no plugin update.
//
// Renown has no fixed game address (renown.tf is its website; its servers come
// and go per playlist), so the connect target is read from Renown's public
// activity feed, the same data its own Play button uses: the open server with
// a connect address, live ones first, then the most players. The feed is
// cached HOP_PARTNER_CACHE_MS and has HOP_PARTNER_TIMEOUT_MS to answer; when it
// fails or no server is open the partner is still listed with address null.
import type { HopPartner } from "@hype/game-contract";

import { CONNECT_TARGET_RE } from "../../servers/format";

export interface HopPartnerConfig {
	/** Public JSON feed `{ servers: [{ connectAddress, players, maxPlayers, status }] }`. */
	feedUrl: string;
	key: string;
	mode: string;
	name: string;
	text: string;
	title: string;
	website: string;
}

/** The partner networks of the hop menu (staff edit this list). */
export const HOP_PARTNERS: readonly HopPartnerConfig[] = [
	{
		feedUrl: "https://api.renown.tf/api/renown/activity",
		key: "renown",
		mode: "Mann vs. Machine",
		name: "Renown",
		text: "Renown is our sister community with more Mann vs. Machine servers.",
		title: "Mann vs. Machine: play on Renown",
		website: "renown.tf",
	},
];

export const HOP_PARTNER_CACHE_MS = 30_000;
export const HOP_PARTNER_TIMEOUT_MS = 2000;

export interface PartnerServer {
	address: string;
	players: number;
	slots: number;
}

const count = (value: unknown): number =>
	typeof value === "number" && Number.isFinite(value) && value > 0
		? Math.floor(value)
		: 0;

/**
 * The server to send players to from a feed body: a valid `host[:port]`
 * connect address and a free slot; live servers first, then most players.
 * Null for anything else (no open server, unexpected body).
 */
export function pickPartnerServer(body: unknown): PartnerServer | null {
	const servers = (body as { servers?: unknown } | null)?.servers;
	if (!Array.isArray(servers)) {
		return null;
	}
	const open: (PartnerServer & { live: boolean })[] = [];
	for (const raw of servers) {
		const s = (raw ?? {}) as Record<string, unknown>;
		const address =
			typeof s.connectAddress === "string" ? s.connectAddress.trim() : "";
		const players = count(s.players);
		const slots = count(s.maxPlayers);
		if (CONNECT_TARGET_RE.test(address) && players < slots) {
			open.push({ address, live: s.status === "live", players, slots });
		}
	}
	open.sort((a, b) => Number(b.live) - Number(a.live) || b.players - a.players);
	const [best] = open;
	return best
		? { address: best.address, players: best.players, slots: best.slots }
		: null;
}

async function loadPartnerServer(
	config: HopPartnerConfig
): Promise<PartnerServer | null> {
	try {
		const res = await fetch(config.feedUrl, {
			headers: { accept: "application/json" },
			signal: AbortSignal.timeout(HOP_PARTNER_TIMEOUT_MS),
		});
		return res.ok ? pickPartnerServer(await res.json()) : null;
	} catch {
		return null;
	}
}

const cache = new Map<
	string,
	{ at: number; server: Promise<PartnerServer | null> }
>();

/** Tests only: forget the cached feeds. */
export function resetHopPartnerCache(): void {
	cache.clear();
}

/** The partner rows of the hop list (feeds cached, never throws). */
export async function hopPartners(now = Date.now()): Promise<HopPartner[]> {
	return await Promise.all(
		HOP_PARTNERS.map(async (config) => {
			let entry = cache.get(config.key);
			if (!entry || now - entry.at >= HOP_PARTNER_CACHE_MS) {
				entry = { at: now, server: loadPartnerServer(config) };
				cache.set(config.key, entry);
			}
			const server = await entry.server;
			return {
				address: server?.address ?? null,
				key: config.key,
				mode: config.mode,
				name: config.name,
				players: server?.players ?? 0,
				slots: server?.slots ?? 0,
				text: config.text,
				title: config.title,
				website: config.website,
			};
		})
	);
}
