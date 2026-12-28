// Pet expeditions (#3612), every five minutes: whoever has pets that are back is
// told, once per trip. The trip pays when the player collects it on the site, so
// a missed run delays only the notification.
import { tellReturnedPets } from "../services/inventory/pets/expeditions";
import { defineJob } from "./types";

export const petExpeditionsJob = defineJob({
	name: "pet-expeditions",
	async run(ctx) {
		const told = await tellReturnedPets(ctx.signal);
		if (told > 0) {
			ctx.log("told players that their pets are back", { told });
		}
		return { told };
	},
	schedule: "*/5 * * * *",
	timeoutMs: 4 * 60_000,
});
