import type {
	Backend,
	LeaderboardRow,
	PlayerCard,
	PlayerLookup,
	Sharing,
} from "../src/backend";
import type { Board } from "../src/definitions";

const toHex = (b: ArrayBuffer) => Buffer.from(b).toString("hex");

export async function keyPair() {
	const keys = (await crypto.subtle.generateKey({ name: "Ed25519" }, true, [
		"sign",
		"verify",
	])) as unknown as CryptoKeyPair;
	const publicHex = toHex(await crypto.subtle.exportKey("raw", keys.publicKey));
	const sign = async (body: string, ts: number | string) =>
		toHex(
			await crypto.subtle.sign(
				{ name: "Ed25519" },
				keys.privateKey,
				new TextEncoder().encode(String(ts) + body)
			)
		);
	return { publicHex, sign };
}

export const ID = {
	alpha: "100000000000000001",
	bravo: "100000000000000002",
	hidden: "100000000000000003",
	nobody: "100000000000000099",
};

/** The server every test command runs in. */
export const GUILD_ID = "300000000000000001";

let interactionSeq = 0;
/** A fresh interaction id, as Discord gives every interaction its own. */
export const interactionId = () => {
	interactionSeq += 1;
	return String(200_000_000_000_000_000n + BigInt(interactionSeq));
};

export const card = (over: Partial<PlayerCard> = {}): PlayerCard => ({
	avatar: "https://avatars.example/a.jpg",
	country: { code: "SG", name: "Singapore" },
	deaths: 10,
	kdr: 2.5,
	kills: 25,
	level: 12,
	name: "Alpha",
	private: false,
	rank: { country: 1, overall: 1, total: 3 },
	score: 9000,
	steamId: "76561198300000001",
	...over,
});

const LINKS: Record<string, PlayerCard> = {
	[ID.alpha]: card(),
	[ID.bravo]: card({
		name: "Bravo [x](https://e.x) @everyone",
		rank: { country: 3, overall: 3, total: 3 },
		score: 5000,
		steamId: "76561198300000002",
	}),
	[ID.hidden]: card({
		name: "Hidden",
		private: true,
		rank: { country: 2, overall: 2, total: 3 },
		score: 7000,
		steamId: "76561198300000003",
	}),
};

const ROWS: Record<Board, LeaderboardRow[]> = {
	countries: [
		{
			countryCode: "SG",
			name: "Singapore",
			players: 3,
			rank: 1,
			score: 21_000,
		},
	],
	dodgeball: [
		{
			countryCode: null,
			name: "Alpha",
			rank: 1,
			skillRating: 1500,
			topSpeed: 88,
		},
	],
	overall: [
		{
			countryCode: "SG",
			kdr: 2.5,
			level: 12,
			name: "Alpha",
			rank: 1,
			score: 9000,
		},
		{
			countryCode: "SG",
			kdr: 1,
			level: 8,
			name: "Bravo [x](https://e.x) @everyone",
			rank: 2,
			score: 5000,
		},
	],
};

/**
 * In-memory backend with the same privacy rule as the server: someone else
 * sees a linked player only when its owner shares it and the profile is not
 * private; everything else is "not_found". Bravo and Hidden share, Alpha
 * does not (the default).
 */
export function fakeBackend() {
	const links = new Map(Object.entries(LINKS));
	const shared = new Set([ID.bravo, ID.hidden]);
	const calls: string[] = [];
	const lookup = (p: PlayerCard | undefined, self: boolean): PlayerLookup =>
		p && (self || !p.private)
			? { player: p, status: "ok" }
			: { status: "not_found" };
	const sharing = (discordId: string): Sharing => ({
		linked: links.has(discordId),
		shared: links.has(discordId) && shared.has(discordId),
	});
	const backend: Backend = {
		leaderboard(board) {
			calls.push(`leaderboard:${board}`);
			return Promise.resolve(ROWS[board]);
		},
		linked(discordId, self) {
			calls.push(`linked:${discordId}:${self}`);
			const visible = self || shared.has(discordId);
			return Promise.resolve(
				lookup(visible ? links.get(discordId) : undefined, self)
			);
		},
		player(query) {
			calls.push(`player:${query}`);
			const p = [...links.values()].find((c) => c.name === query);
			return Promise.resolve(lookup(p, false));
		},
		setSharing(discordId, on) {
			calls.push(`setSharing:${discordId}:${on}`);
			if (links.has(discordId) && on) {
				shared.add(discordId);
			} else {
				shared.delete(discordId);
			}
			return Promise.resolve(sharing(discordId));
		},
		sharing(discordId) {
			calls.push(`sharing:${discordId}`);
			return Promise.resolve(sharing(discordId));
		},
		unlink(discordId) {
			calls.push(`unlink:${discordId}`);
			shared.delete(discordId);
			return Promise.resolve(links.delete(discordId));
		},
	};
	return { backend, calls, links, shared };
}

/** A slash command as Discord sends it from a server. `over` replaces top-level fields. */
export const command = (
	name: string,
	discordId: string,
	options?: { name: string; type: number; value: unknown }[],
	over: Record<string, unknown> = {}
) => ({
	data: { name, ...(options ? { options } : {}) },
	guild_id: GUILD_ID,
	id: interactionId(),
	member: { user: { id: discordId, username: "tester" } },
	type: 2,
	...over,
});

/** Discord's PING (sent when the endpoint URL is saved). */
export const ping = () => ({ id: interactionId(), type: 1 });
