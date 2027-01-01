// Who a search in a list of runs finds (MvM #1893, Deathrun #4164), and whose
// runs the public lists never single out.
import { plainPlayerName } from "@hype/contracts/colour-codes";
import { isSteamId64 } from "@hype/contracts/tf2-shared/steam-id64";
import { ProfileModel } from "@hype/db";

import { socialForbidden } from "../social/errors";
import { cached } from "./cache";

const NAMES_CACHE_MS = 60_000;

/** Private profiles (Settings, Privacy). */
const PRIVATE = { "settings.privateProfile": true } as const;

const isPrivate = async (steamId: string): Promise<boolean> =>
	(await ProfileModel.exists({ ...PRIVATE, steamId })) !== null;

/**
 * For the public lists, which never know who asks: the runs of one player are
 * a part of their profile, so a private one is a 403. In the runs of everybody
 * they are named, as on every board. Their own page reads
 * GET /api/social/profiles/:steamId/...
 */
export async function assertPublicRuns(steamId: string): Promise<void> {
	if (await isPrivate(steamId)) {
		throw socialForbidden("This profile is private.");
	}
}

/** Case and accents ignored, as FOLDED does in the other searches (#770). */
const { compare } = new Intl.Collator("en", { sensitivity: "base" });

/** Whether the name starts with the words: U+FFFF comes after every letter. */
const startsWith = (name: string, q: string) =>
	compare(name, q) >= 0 && compare(name, `${q}\uFFFF`) < 0;

/**
 * The names of everybody with a run, by SteamID64: as the pages write them,
 * without the colour codes some players keep in theirs.
 */
const runnerNames = (
	list: string,
	runners: () => Promise<string[]>
): Promise<Map<string, string>> =>
	cached(`${list}:names`, NAMES_CACHE_MS, async () => {
		const profiles = await ProfileModel.find({
			steamId: { $in: await runners() },
		})
			.select("name steamId")
			.lean<{ name?: string; steamId: string }[]>();
		return new Map(
			profiles.map(({ name, steamId }) => [steamId, plainPlayerName(name)])
		);
	});

/**
 * Players of a list whose name starts with the words, or the one with this
 * SteamID. Without private profiles: a search for one would list their runs.
 * `runners` is everybody in the list.
 */
export async function runnersNamed(
	list: string,
	runners: () => Promise<string[]>,
	q: string
): Promise<string[]> {
	if (isSteamId64(q)) {
		return (await isPrivate(q)) ? [] : [q];
	}
	// Not a search in all profiles (#3104): thousands start with the same two
	// letters, so it ran out of time and found nobody.
	const found = [...(await runnerNames(list, runners))]
		.filter(([, name]) => startsWith(name, q))
		.map(([steamId]) => steamId);
	if (found.length === 0) {
		return [];
	}
	// Asked each time: who hides their profile is gone from the search at once.
	const hidden = new Set(
		await ProfileModel.distinct("steamId", {
			...PRIVATE,
			steamId: { $in: found },
		})
	);
	return found.filter((steamId) => !hidden.has(steamId));
}
