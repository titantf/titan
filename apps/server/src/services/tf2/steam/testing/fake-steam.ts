// TEST ONLY: a stand-in for Steam's Web API behind a real SteamWebApi and
// SteamReader, so tests run every line of the Steam module without a network
// call. It answers GetPlayerItems and ResolveVanityURL in Steam's documented
// format from backpacks and profile names a test sets, and can be told to
// fail the next calls the ways Steam fails. Never imported by the app.

import { createMemoryBudget } from "../budget";
import type { SteamReader } from "../reader";
import { createSteamReader } from "../reader";
import {
	createSteamWebApi,
	PLAYER_ITEMS_PATH,
	RESOLVE_VANITY_PATH,
	STEAM_API_ORIGIN,
} from "../web-api";

/** The key the fake Steam expects. Tests assert it never leaves the server. */
export const TEST_STEAM_KEY = "FAKE0STEAM0KEY0D2C49E1B7A3F80C1E";

/** What a call answers instead of the backpack or name: an HTTP status, or no answer at all. */
export type FakeFailure =
	| { body?: unknown; headers?: Record<string, string>; status: number }
	| "network";

/** One call Steam received, without its key. */
export interface FakeCall {
	params: Record<string, string>;
	path: string;
}

export interface FakeSteam {
	/** Every call so far, oldest first. */
	readonly calls: FakeCall[];
	/** Answers the next calls with these failures, one each. */
	failNext: (...failures: FakeFailure[]) => void;
	fetch: typeof fetch;
	/** Every key a call carried. */
	readonly keysSeen: string[];
	/** Forgets backpacks, names, failures and calls. */
	reset: () => void;
	setBackpack: (steamId: string, items: unknown[]) => void;
	setPrivate: (steamId: string) => void;
	setVanity: (name: string, steamId: string) => void;
}

/** GetPlayerItems statuses (Valve's documentation). */
const STATUS = { ok: 1, private: 15, unknown: 18 } as const;
const VANITY = { found: 1, noMatch: 42 } as const;

const json = (body: unknown, status = 200, headers = {}): Response =>
	new Response(JSON.stringify(body), {
		headers: { "content-type": "application/json", ...headers },
		status,
	});

export function createFakeSteam(): FakeSteam {
	const backpacks = new Map<string, unknown[] | "private">();
	const names = new Map<string, string>();
	const failures: FakeFailure[] = [];
	const calls: FakeCall[] = [];
	const keysSeen: string[] = [];

	function playerItems(steamId: string): Response {
		const backpack = backpacks.get(steamId);
		if (backpack === "private") {
			return json({ result: { status: STATUS.private } });
		}
		if (!backpack) {
			return json({ result: { status: STATUS.unknown } });
		}
		return json({
			result: { items: backpack, num_backpack_slots: 300, status: STATUS.ok },
		});
	}

	function resolveVanity(name: string): Response {
		const steamId = names.get(name.toLowerCase());
		return json({
			response: steamId
				? { steamid: steamId, success: VANITY.found }
				: { message: "No match", success: VANITY.noMatch },
		});
	}

	function answer(input: string | URL | Request): Response {
		const url = new URL(input instanceof Request ? input.url : String(input));
		const { key = "", ...params } = Object.fromEntries(url.searchParams);
		keysSeen.push(key);
		calls.push({ params, path: url.pathname });
		const failure = failures.shift();
		if (failure === "network") {
			// Like a real fetch error, the text names the URL, and so the key.
			throw new TypeError(`fetch failed: ${url.href}`);
		}
		if (failure) {
			return json(failure.body ?? {}, failure.status, failure.headers);
		}
		if (url.origin !== STEAM_API_ORIGIN || key !== TEST_STEAM_KEY) {
			return json({}, 403);
		}
		if (url.pathname === PLAYER_ITEMS_PATH) {
			return playerItems(params.steamid ?? "");
		}
		if (url.pathname === RESOLVE_VANITY_PATH) {
			return resolveVanity(params.vanityurl ?? "");
		}
		return json({}, 404);
	}

	const fakeFetch = (input: string | URL | Request): Promise<Response> => {
		try {
			return Promise.resolve(answer(input));
		} catch (error) {
			return Promise.reject(error);
		}
	};

	return {
		calls,
		failNext: (...next) => {
			failures.push(...next);
		},
		fetch: Object.assign(fakeFetch, { preconnect: fetch.preconnect }),
		keysSeen,
		reset() {
			backpacks.clear();
			names.clear();
			failures.length = 0;
			calls.length = 0;
			keysSeen.length = 0;
		},
		setBackpack: (steamId, items) => {
			backpacks.set(steamId, items);
		},
		setPrivate: (steamId) => {
			backpacks.set(steamId, "private");
		},
		setVanity: (name, steamId) => {
			names.set(name.toLowerCase(), steamId);
		},
	};
}

export interface FakeReaderOptions {
	/** The key the reader sends; TEST_STEAM_KEY by default, undefined for none. */
	key?: string | undefined;
	now?: () => number;
	perDay?: number;
	perMinute?: number;
}

/** A real SteamReader (cache, budget, Web API client) on the fake Steam. */
export function fakeSteamReader(
	steam: FakeSteam,
	{ now, perDay, perMinute, ...options }: FakeReaderOptions = {}
): SteamReader {
	const key = "key" in options ? options.key : TEST_STEAM_KEY;
	return createSteamReader({
		api: createSteamWebApi({ fetch: steam.fetch, key: () => key, now }),
		budget: createMemoryBudget({ now, perDay, perMinute }),
		now,
	});
}

/** TF2's class numbers in an item's "equipped" (TF_CLASS_*). */
export const STEAM_CLASS = {
	demoman: 4,
	engineer: 9,
	heavy: 6,
	medic: 5,
	pyro: 7,
	scout: 1,
	sniper: 2,
	soldier: 3,
	spy: 8,
} as const;

/** TF2's loadout position numbers in an item's "equipped". */
export const STEAM_SLOT = {
	head: 7,
	melee: 2,
	misc: 8,
	primary: 0,
	secondary: 1,
} as const;

/** Item attributes by their defindex in TF2's item schema. */
export const ATTRIBUTE = {
	australium: 2027,
	effect: 134,
	festivized: 2053,
	killstreakTier: 2025,
	paintBlu: 261,
	paintRed: 142,
	sheen: 2014,
} as const;

export interface ItemInput {
	attributes?: Record<number, number>;
	customName?: string;
	defindex: number;
	/** [class, position] pairs where the item is equipped. */
	equipped?: [keyof typeof STEAM_CLASS, keyof typeof STEAM_SLOT][];
	id: number;
	quality?: number;
}

/** One GetPlayerItems item as Steam sends it. */
export function steamItem({
	attributes = {},
	customName,
	defindex,
	equipped = [],
	id,
	quality = 6,
}: ItemInput) {
	return {
		attributes: Object.entries(attributes).map(([attribute, value]) => ({
			defindex: Number(attribute),
			float_value: value,
			value,
		})),
		...(customName ? { custom_name: customName } : {}),
		defindex,
		...(equipped.length > 0
			? {
					equipped: equipped.map(([tfClass, position]) => ({
						class: STEAM_CLASS[tfClass],
						slot: STEAM_SLOT[position],
					})),
				}
			: {}),
		id,
		inventory: 2_147_483_648 + id,
		level: 1,
		original_id: id,
		quality,
		quantity: 1,
	};
}
