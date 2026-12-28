// Battle of Titan.TF (#108): opens and counts the rounds, enters players,
// pays the places and posts the result (services/tournaments/run.ts).
import { runTournaments } from "../services/tournaments/run";
import { defineJob } from "./types";

export const tournamentsJob = defineJob({
	name: "tournaments",
	onTheMinute: true,
	async run(ctx) {
		const result = await runTournaments(new Date(), {
			signal: ctx.signal,
			upMs: process.uptime() * 1000,
		});
		if (Object.values(result).some((count) => count > 0)) {
			ctx.log("moved the tournament on", { ...result });
		}
		return { ...result };
	},
	runOnStart: true,
	schedule: "* * * * *",
	timeoutMs: 55_000,
});
