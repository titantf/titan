// Win runs (#213): a finished round. It counts with enough real players on both
// teams who really played it. The team someone played longest on decides, so
// going to the winning team near the end does not help. A round that a map
// change cuts off never gets here. On Slender Fortress everybody plays RED
// (titan-maps/roundtime.sp), so those rounds never have a second team.
import { WIN_RUN } from "@hype/contracts/win-run";
import type { mapsRoundEnd } from "@hype/game-contract";
import type { z } from "zod";

import type { EventCtx } from "../core/registry";
import { type RunResult, runsCount, settleGame } from "./settle";

type Round = z.infer<(typeof mapsRoundEnd)["payload"]>;

const TEAM_OF = { blu: 3, red: 2, stalemate: 0 } as const;

/**
 * Who won and who lost the round, nobody when it does not count. Someone who
 * left, went away or changed teams before the end does not get the win, but
 * does get the loss.
 */
export function roundResults({
	played,
	seconds,
	winner,
}: Pick<Round, "played" | "seconds" | "winner">): RunResult[] {
	const { minPerTeam, minSeconds, minShare } = WIN_RUN.round;
	const winners = TEAM_OF[winner];
	if (winners === 0 || seconds < minSeconds) {
		return [];
	}
	const rows = new Map(
		played
			.filter((row) => row.seconds >= seconds * minShare)
			.map((row) => [row.steamId, row])
	);
	const onTeam = { 2: 0, 3: 0 };
	for (const { team } of rows.values()) {
		onTeam[team] += 1;
	}
	if (Math.min(onTeam[2], onTeam[3]) < minPerTeam) {
		return [];
	}
	return [...rows.values()]
		.filter(({ left, team }) => !(left && team === winners))
		.map(({ steamId, team }) => ({ steamId, won: team === winners }));
}

export async function settleRound(
	ctx: EventCtx,
	round: Round
): Promise<RunResult[]> {
	if (!runsCount(ctx)) {
		return [];
	}
	return await settleGame(
		ctx,
		{
			key: `round:${ctx.eventId}`,
			kind: "round",
			map: round.map,
			startedAt: new Date(ctx.occurredAt.getTime() - round.seconds * 1000),
		},
		roundResults(round)
	);
}
