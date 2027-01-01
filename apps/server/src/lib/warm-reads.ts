// The reads of the pages visitors open first, which a new process asks itself
// before it takes anybody. A fresh one has empty lists and code it has never
// run: a release that met a wave of profile pages answered them in 6 to 15 s,
// and the same wave ten seconds later in 28 ms (titan#2032).
import { REQUEST_ID_HEADER } from "@hype/contracts/request-id";
import { ProfileModel } from "@hype/db";

/** No further player's page after this long: a start must not wait for it. */
export const WARM_READS_MS = 6000;
/** Whose pages are read: the players who were on the website last. */
export const WARM_PLAYERS = 12;

/** The same answer for every visitor. */
export const SHARED_READS: readonly string[] = [
	"/api/core/home",
	"/api/hunt",
	"/api/servers",
	"/api/servers/now",
	"/api/servers/top",
	"/api/servers/playercount",
	"/api/stats/leaderboards/missions/board?mission=mvm_coaltown",
	"/api/stats/leaderboards/missions/stars?mission=mvm_coaltown",
];

/** What the profile page of one player and its tabs read (web `profile-page.tsx`). */
export const profileReads = (steamId: string): string[] => [
	`/api/social/profiles/${steamId}`,
	`/api/social/profiles/${steamId}/activity`,
	`/api/social/profiles/${steamId}/bans?type=all`,
	`/api/social/profiles/${steamId}/card`,
	`/api/social/profiles/${steamId}/deathrun`,
	`/api/social/profiles/${steamId}/featured-stats`,
	`/api/social/profiles/${steamId}/levels`,
	`/api/social/profiles/${steamId}/missions`,
	`/api/social/follows/${steamId}/counts`,
	`/api/social/feed?author=${steamId}&scope=all`,
	`/api/bounty-heads/players/${steamId}`,
	`/api/chat/couples/${steamId}`,
	`/api/inventory/collection/${steamId}`,
	`/api/inventory/users/${steamId}/items`,
	`/api/legends/stats/players/${steamId}`,
	`/api/market/reputation?players=${steamId}`,
	`/api/medals/players/${steamId}`,
	`/api/pets/book/${steamId}`,
	`/api/progression/seasons/players/${steamId}`,
	`/api/servers/sponsored-by/${steamId}`,
	`/api/titles/players/${steamId}`,
	`/api/worn-look/players/${steamId}`,
];

interface App {
	request: (
		path: string,
		init: { headers: Record<string, string> }
	) => Promise<Response> | Response;
}

async function lastVisitors(): Promise<string[]> {
	const rows = await ProfileModel.find()
		.sort({ lastSeenWebAt: -1, _id: -1 })
		.limit(WARM_PLAYERS)
		.select("steamId")
		.lean();
	return rows.map((row) => row.steamId);
}

/**
 * Asks `app` the shared reads, then one player's page after the other. An
 * answer that is an error is left alone: its first visitor asks again. The
 * request id names these reads in the log. Returns how many were asked.
 */
export async function warmReads(
	app: App,
	{
		limitMs = WARM_READS_MS,
		players = lastVisitors,
	}: { limitMs?: number; players?: () => Promise<string[]> } = {}
): Promise<number> {
	const until = performance.now() + limitMs;
	let asked = 0;
	const ask = (paths: readonly string[]) =>
		Promise.all(
			paths.map(async (path) => {
				asked += 1;
				const res = await app.request(path, {
					headers: { [REQUEST_ID_HEADER]: `warm-start-${asked}` },
				});
				await res.arrayBuffer();
			})
		);
	const [steamIds] = await Promise.all([players(), ask(SHARED_READS)]);
	for (const steamId of steamIds) {
		if (performance.now() >= until) {
			break;
		}
		// biome-ignore lint/performance/noAwaitInLoops: one page at a time, the other copies start on the same processors
		await ask(profileReads(steamId));
	}
	return asked;
}
