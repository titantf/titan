// Scheduled jobs of the inventory package that finish once: each leaves a
// marker in `data_migrations`, and every run after that is a single read.
import { givePlaytimeLooksOnce } from "../services/flair/playtime-looks";
import { moveStarredTagsOnce } from "../services/inventory/name-tag-release";
import { moveRevolversOnce } from "../services/inventory/random-weapons/revolver-slot";
import { fixItemLooksOnce } from "../services/inventory/staff-items/fix-item-looks";
import { switchItemRulesOnce } from "../services/inventory/staff-items/switch-item-rules";
import { switchItemsOnOnce } from "../services/inventory/staff-items/switch-items-on";
import { moveWeaponPicksOnce } from "../services/inventory/weapon-slots";
import { defineJob, type Job } from "./types";

/**
 * Eight shop items made with every trade switch off by the old default get
 * them on (#530), each with its item history row. Runs until it finishes once
 * (a marker in `data_migrations`), so a switch the owner turns off later stays
 * off; after that every run is a single read.
 */
const switchItemsOnJob = defineJob({
	name: "switch-items-on",
	async run(ctx) {
		const report = await switchItemsOnOnce();
		if (report) {
			ctx.log("turned on the trade switches of shop items", { ...report });
		}
		return report ?? { done: true };
	},
	runOnStart: true,
	schedule: "37 * * * *", // hourly until it has run once
});

/**
 * Nine items get the trade switches that fit how players get them (#2019),
 * each with its item history row. Runs until it finishes once, like the job
 * above; an item that is not as expected is left alone and is in the log.
 */
const switchItemRulesJob = defineJob({
	name: "switch-item-rules",
	async run(ctx) {
		const report = await switchItemRulesOnce();
		if (report) {
			ctx.log("changed the trade switches of items", { ...report });
		}
		return report ?? { done: true };
	},
	runOnStart: true,
	schedule: "39 * * * *", // hourly until it has run once
});

/**
 * Gives the text items without a picture one and corrects two item names
 * (#4808), each with its item history row. Runs until it finishes once, like
 * the jobs above, so a later edit by staff stays.
 */
const fixItemLooksJob = defineJob({
	name: "fix-item-looks",
	async run(ctx) {
		const report = await fixItemLooksOnce();
		if (report) {
			ctx.log("corrected pictures and names of items", { ...report });
		}
		return report ?? { done: true };
	},
	runOnStart: true,
	schedule: "41 * * * *", // hourly until it has run once
});

/**
 * Looks that hours on Titan servers gave, sold in the Shop since #438: every
 * player who had the hours by then keeps them. Runs until it finishes once (a
 * marker in `data_migrations`); after that every run is a single read.
 */
const playtimeLooksJob = defineJob({
	name: "playtime-looks",
	async run(ctx) {
		const report = await givePlaytimeLooksOnce();
		if (report) {
			ctx.log("gave the play time looks to players who had the hours", {
				...report,
			});
		}
		return report ?? { done: true };
	},
	runOnStart: true,
	schedule: "43 * * * *", // hourly until it has run once
});

/**
 * Spy revolvers with random stats that were stored in the sapper's slot move
 * to the gun slot, with their loadout picks (#3230). Runs until a run finds
 * nothing left (a marker in `data_migrations`); after that every run is a
 * single read.
 */
const revolverSlotJob = defineJob({
	name: "revolver-slot",
	async run(ctx) {
		const report = await moveRevolversOnce();
		if (report) {
			ctx.log("moved revolvers with random stats to the gun slot", {
				...report,
			});
		}
		return report ?? { done: true };
	},
	runOnStart: true,
	schedule: "47 * * * *", // hourly until nothing is left
});

/**
 * Name tags made for after the name (a "*" in the item name) that are still
 * worn before it move to the slot after the name (#231), when that slot of the
 * preset is empty. Runs until it finishes once (a marker in `data_migrations`),
 * so a tag a player puts back in front stays there; after that every run is a
 * single read.
 */
const starredNameTagsJob = defineJob({
	name: "starred-name-tags",
	async run(ctx) {
		const result = await moveStarredTagsOnce({ signal: ctx.signal });
		if (result) {
			ctx.log("moved starred name tags to the slot after the name", {
				...result,
			});
		}
		return result ?? { done: true };
	},
	runOnStart: true,
	schedule: "31 * * * *", // hourly until it has run once
});

/**
 * The picks of custom weapons move to slot ids of their own (#5878). Runs until
 * a run finds nothing left (a marker in `data_migrations`); after that every
 * run is a single read.
 */
const weaponSlotsJob = defineJob({
	name: "weapon-slots",
	async run(ctx) {
		const report = await moveWeaponPicksOnce();
		if (report) {
			ctx.log("moved weapon picks to slots of their own", { ...report });
		}
		return report ?? { done: true };
	},
	runOnStart: true,
	schedule: "*/5 * * * *", // every five minutes until nothing is left
});

export const inventoryOnceJobs: Job[] = [
	switchItemRulesJob,
	switchItemsOnJob,
	fixItemLooksJob,
	playtimeLooksJob,
	revolverSlotJob,
	starredNameTagsJob,
	weaponSlotsJob,
];
