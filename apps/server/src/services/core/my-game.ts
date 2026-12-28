// Where the signed-in player's TF2 is (#1319), for the launcher's account card.
// On one of our servers the game session knows. Anywhere else it is what Steam
// tells about the player (GetPlayerSummaries, what friends see in Steam), so
// nothing reads the game. Nothing is stored, and only the player gets it.
import type { MyGame } from "@hype/contracts/core";

import { ENV } from "../../env.server";
import { playingOf } from "../social/playing";
import {
	fetchSteamSummaries,
	STEAM_SUMMARIES_MAX,
	type SteamPlayerGame,
} from "./steam";

const TF2_APP_ID = "440";
/** Steam's relay hands out these in place of a server's own address. */
const RELAY_PREFIX = "169.254.";
/** One question to Steam for everyone waiting, at most this often. */
const STEAM_EVERY_MS = 3000;

const UNKNOWN: MyGame = { address: null, server: null, state: "unknown" };

/** What Steam's answer about a player says about their TF2. */
export function gameOf(summary: SteamPlayerGame | null | undefined): MyGame {
	if (summary?.gameid !== TF2_APP_ID) {
		return UNKNOWN;
	}
	const address = summary.gameserverip?.trim() ?? "";
	if (!address || address.startsWith("0.0.0.0")) {
		return { address: null, server: null, state: "menu" };
	}
	return {
		address: address.startsWith(RELAY_PREFIX) ? null : address,
		server: null,
		state: "server",
	};
}

type AskSteam = (
	steamIds: readonly string[]
) => Promise<SteamPlayerGame[] | null>;

/**
 * Everyone who asks within `everyMs` shares one question to Steam: its key has
 * a daily limit, and the launcher asks every few seconds.
 */
export function sharedSummaries(ask: AskSteam, everyMs = STEAM_EVERY_MS) {
	const waiting = new Map<
		string,
		PromiseWithResolvers<SteamPlayerGame | null>
	>();
	let nextAt = 0;
	let planned = false;

	const plan = () => {
		if (planned || waiting.size === 0) {
			return;
		}
		planned = true;
		setTimeout(flush, Math.max(0, nextAt - Date.now()));
	};

	async function flush() {
		planned = false;
		nextAt = Date.now() + everyMs;
		const batch = [...waiting].slice(0, STEAM_SUMMARIES_MAX);
		for (const [steamId] of batch) {
			waiting.delete(steamId);
		}
		plan();
		const players = await ask(batch.map(([steamId]) => steamId)).catch(
			() => null
		);
		const byId = new Map(players?.map((p) => [p.steamid, p]));
		for (const [steamId, answer] of batch) {
			answer.resolve(byId.get(steamId) ?? null);
		}
	}

	return (steamId: string): Promise<SteamPlayerGame | null> => {
		const answer =
			waiting.get(steamId) ?? Promise.withResolvers<SteamPlayerGame | null>();
		waiting.set(steamId, answer);
		plan();
		return answer.promise;
	};
}

const summaryOf = sharedSummaries((steamIds) =>
	fetchSteamSummaries(ENV.STEAM_API_KEY ?? "", steamIds)
);

/** Our own game session first, then Steam. */
export async function myGame(
	profile: Parameters<typeof playingOf>[0] | null | undefined,
	steamId: string | null | undefined
): Promise<MyGame> {
	const playing = profile ? playingOf(profile) : null;
	if (playing) {
		return {
			address: playing.address || null,
			server: playing.country
				? `[${playing.country}] ${playing.server}`
				: playing.server,
			state: "server",
		};
	}
	return steamId && ENV.STEAM_API_KEY
		? gameOf(await summaryOf(steamId))
		: UNKNOWN;
}
