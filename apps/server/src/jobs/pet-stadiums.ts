// Pet stadiums (#3613), every five minutes: pick the stadiums of the day, count the hours the pets stayed,
// send the hungry ones home, and pay each day once it is over. A missed run
// loses nothing: the next one counts the hours it missed.
import { pickStadiumsOfDay } from "../services/inventory/pets/stadium-day";
import {
	payStadiumDays,
	settleDueStadiums,
} from "../services/inventory/pets/stadium-upkeep";
import { defineJob } from "./types";

export const petStadiumsJob = defineJob({
	name: "pet-stadiums",
	partFailed:
		"Some players did not get their credits for a day of a pet stadium. It tries again every 5 minutes.",
	async run(ctx) {
		await pickStadiumsOfDay();
		const settled = await settleDueStadiums(ctx.signal);
		const { failed, paid } = await payStadiumDays(ctx.signal);
		if (settled + paid + failed > 0) {
			ctx.log("counted and paid pet stadiums", { failed, paid, settled });
		}
		return { failed, paid, settled };
	},
	schedule: "*/5 * * * *",
	timeoutMs: 4 * 60_000,
});
