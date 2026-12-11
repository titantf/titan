// What the /api/tf2/steam routes answer, on the server's own Steam reader and
// TF2 item data. The routes add sign-in, rate limits and validation; the
// Steam id of "my own loadout" is always the session's, never a request
// field.

import type {
	PlayerEquipped,
	ResolvedPlayer,
	SteamStatus,
} from "@hype/contracts/tf2-steam";

import { createClassItems } from "../catalog/class-items";
import { tf2JsonSource } from "../catalog/source";
import { defaultSteamReader } from "./default-reader";
import type { EquippedReader } from "./equipped";
import { createEquippedReader, nothingEquipped } from "./equipped";
import { hiddenOnTitan, resolvePlayer } from "./players";
import type { SteamReader } from "./reader";

let equipped: { read: EquippedReader; steam: SteamReader } | null = null;

/** The equipped reader on the server's Steam reader; rebuilt when tests swap that reader. */
function equippedReader(): EquippedReader {
	const steam = defaultSteamReader();
	if (equipped?.steam !== steam) {
		equipped = {
			read: createEquippedReader({
				items: createClassItems(tf2JsonSource()),
				steam,
			}),
			steam,
		};
	}
	return equipped.read;
}

/** Whether the player search can be used: the server has its Steam Web API key. */
export function steamStatus(): SteamStatus {
	return { profileSearch: defaultSteamReader().configured() };
}

/** The player behind what a person typed into the player search. */
export function findPlayer(q: string): Promise<ResolvedPlayer> {
	return resolvePlayer(q, defaultSteamReader());
}

/**
 * What each class of a player has equipped, for `viewerId` (null when signed
 * out). A player who keeps their titan.tf profile or inventory private shows
 * nothing to anyone else, and Steam is not asked.
 */
export async function equippedOf(
	steamId: string,
	viewerId: string | null
): Promise<PlayerEquipped> {
	if (await hiddenOnTitan(steamId, viewerId)) {
		return nothingEquipped(steamId, new Date());
	}
	return equippedReader()(steamId);
}

/** The signed-in player's own equipped items; `steamId` is the session's. */
export function ownEquipped(
	steamId: string,
	refresh: boolean
): Promise<PlayerEquipped> {
	return equippedReader()(steamId, { refresh });
}
