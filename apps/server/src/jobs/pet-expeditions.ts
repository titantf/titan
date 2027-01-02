// Pet expeditions (#3612), every minute: whoever has pets that are back is told,
// once per trip, and a minute of play on the map the pets visit is taken off the
// trip (#6995). The trip pays when the player collects it, so a missed run
// delays the notification and costs that minute.
import {
	countPlay,
	playersOnMaps,
} from "../services/inventory/pets/expedition-play";
import { tellReturnedPets } from "../services/inventory/pets/expeditions";
import { defineJob } from "./types";

export const petExpeditionsJob = defineJob({
	name: "pet-expeditions",
	async run(ctx) {
		const told = await tellReturnedPets(ctx.signal);
		const now = new Date();
		const played = await countPlay(await playersOnMaps(now), now);
		if (told > 0) {
			ctx.log("told players that their pets are back", { told });
		}
		return { played, told };
	},
	schedule: "* * * * *",
	timeoutMs: 50_000,
});
