// The chat line when a stadium changes hands (#3613), only on the servers that
// play its map now. It is sent after the change is final, and a line that cannot
// be sent never undoes it. The server somebody did it on from the menu in the
// game (#6994) is left out: its plugin says it.
import { logEvent } from "../../../lib/request-log";
import { rconSafe } from "../../casino/common";
import { queueRconCommand } from "../../servers/game";
import { liveRows } from "../../servers/live-state/read";
import type { Owner } from "../items";
import { mapTitle, stadiumMap } from "./stadium-maps";
import { cardsOf } from "./stadium-players";

export async function announceStadium(
	map: string,
	{ guild, won }: { guild: string | null; won: boolean },
	owner: Owner,
	notOn: unknown = null
): Promise<void> {
	try {
		const rows = (await liveRows()).filter(
			(row) =>
				row.players > 0 &&
				stadiumMap(row.map) === map &&
				String(row.serverId) !== String(notOn)
		);
		if (rows.length === 0) {
			return;
		}
		const id = String(owner.userId);
		const player = (await cardsOf([id])).get(id)?.name ?? "A player";
		const who = rconSafe(guild ? `${player} (${guild})` : player);
		const place = rconSafe(await mapTitle(map));
		const line = won
			? `${who} won the pet stadium of ${place}!`
			: `${who} took the empty pet stadium of ${place}.`;
		await Promise.all(
			rows.map(({ serverId }) =>
				queueRconCommand({
					command: `sm_ga_chat ${line} Type !pets stadium to see it.`,
					issuerJob: "website_job",
					serverId,
				})
			)
		);
	} catch (error) {
		logEvent("warn", { action: "pets.stadium_chat_failed", map }, error);
	}
}
