import { plainText } from "@hype/contracts/colour-codes";
// What a coinflip search reads (lobby list, filtered in the browser).
import type { CoinflipSummary } from "./types";

/**
 * "#123", both players' names and SteamIDs and the host's items (quality and
 * name), so "#123", a player or "strange rocket" find a flip.
 */
export const coinflipSearchText = (cf: CoinflipSummary): string =>
	[
		`#${cf.number}`,
		cf.host?.name ?? "",
		cf.host?.steamId ?? "",
		cf.participant?.name ?? "",
		cf.participant?.steamId ?? "",
		...cf.hostItems.map((i) => `${i.quality} ${plainText(i.name)}`),
	].join(" ");
