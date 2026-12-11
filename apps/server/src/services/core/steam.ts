import type { SteamPlayerSummary } from "@hype/auth/plugins/steam";

const SUMMARIES_URL =
	"https://api.steampowered.com/ISteamUser/GetPlayerSummaries/v0002/";

/** Steam persona names had `<` and `>` stripped in legacy; React escapes now, but keep names tidy. */
export const cleanPersonaName = (name: string): string =>
	name.replace(/[<>]/gu, "").trim().slice(0, 64);

/** GetPlayerSummaries over HTTPS (legacy used plain http). Returns null on any failure. */
export async function fetchSteamSummary(
	apiKey: string,
	steamId: string,
	doFetch: typeof fetch = fetch
): Promise<SteamPlayerSummary | null> {
	const url = new URL(SUMMARIES_URL);
	url.searchParams.set("key", apiKey);
	url.searchParams.set("steamids", steamId);
	try {
		const res = await doFetch(url, { signal: AbortSignal.timeout(5000) });
		if (!res.ok) {
			return null;
		}
		const body = (await res.json()) as {
			response?: { players?: SteamPlayerSummary[] };
		};
		return body.response?.players?.find((p) => p.steamid === steamId) ?? null;
	} catch {
		return null;
	}
}
