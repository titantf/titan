// Work package: workshop — extra scheduled jobs owned by this package (append here).
import { listAcceptedWorkshopItems } from "../services/inventory/staff-items/workshop-backfill";
import { checkCreatorCopies } from "../services/inventory/staff-items/workshop-creator-copy";
import { regenerateWorkshopItemImages } from "../services/inventory/staff-items/workshop-item-images";
import { runWorkshopPublishes } from "../services/workshop/publish/run";
import { recountWorkshopSocial } from "../services/workshop/social-recount";
import { sweepUploads } from "../services/workshop/uploads";
import type { Job } from "./types";
import { defineJob } from "./types";

/**
 * Rebuilds workshop vote counters, the "Top" / "Best" sort keys, favourite
 * counts and collection scores from their source rows. Run once after the
 * deploy that adds votes and collections and after the legacy import
 * (POST /api/jobs/workshop-recount/run), then nightly to fix drift.
 * Pure recomputation → idempotent.
 */
const workshopRecount = defineJob({
	name: "workshop-recount",
	async run(ctx) {
		return await recountWorkshopSocial(ctx.signal);
	},
	schedule: "37 4 * * *", // daily 04:37 UTC
	timeoutMs: 30 * 60_000,
});

/**
 * Deletes Item Designer sounds nobody attached to a submission within 24
 * hours (bytes and record), and finishes removals a crash interrupted.
 * Deleting what is already gone is a no-op → idempotent.
 */
const workshopUploadSweep = defineJob({
	name: "workshop-upload-sweep",
	async run() {
		return await sweepUploads();
	},
	schedule: "17 * * * *", // hourly at :17 UTC
});

/**
 * Accepted workshop items always reach the shop (#1330): every accepted item
 * submission with no store item yet that can be sold as it is gets listed
 * (services/inventory/staff-items/workshop-backfill), with the same history
 * row an accept writes. On each deploy and hourly; a listed submission is
 * skipped, so a run with nothing to list is two small reads.
 */
const workshopShopListing = defineJob({
	name: "workshop-shop-listing",
	async run(ctx) {
		const counts = await listAcceptedWorkshopItems();
		if (counts?.listed) {
			ctx.log("listed accepted workshop items in the shop", { ...counts });
		}
		if (counts?.failed.length) {
			await ctx.alert(
				"listing-failed",
				"Accepted workshop items could not be listed in the shop: make them in the Item Editor.",
				{ submissionIds: counts.failed }
			);
		}
		return counts ?? { skipped: "no root or admin account" };
	},
	runOnStart: true,
	schedule: "23 * * * *", // hourly at :23 UTC
});

/**
 * Accepted workshop items show their generated item picture, never the
 * Workshop thumbnail (#1364): every store item made from an accepted item
 * submission whose picture is that thumbnail, or none, gets the picture an
 * accept gives now (services/inventory/staff-items/workshop-item-images).
 * One that cannot be made is alerted to staff, who add it in the Item
 * Editor. On each deploy and hourly; a fixed item is skipped.
 */
const workshopItemImages = defineJob({
	name: "workshop-item-images",
	async run(ctx) {
		const counts = await regenerateWorkshopItemImages();
		if (counts.updated) {
			ctx.log("gave accepted workshop items their item picture", {
				checked: counts.checked,
				updated: counts.updated,
			});
		}
		if (counts.failed.length) {
			await ctx.alert(
				"image-failed",
				"Accepted workshop items show their Workshop thumbnail and no item picture can be made for them: add one in the Item Editor.",
				{ failed: counts.failed }
			);
		}
		return { ...counts };
	},
	runOnStart: true,
	schedule: "41 * * * *", // hourly at :41 UTC
});

/**
 * Did every creator get a copy of their accepted item (#473)? An accept gives
 * it; this counts the accepted items whose creator has none, the ones from
 * before that included (services/inventory/staff-items/workshop-creator-copy).
 * Reads only: scripts/workshop-creator-copies.ts gives what is missing. On
 * each deploy and daily.
 */
const workshopCreatorCopies = defineJob({
	name: "workshop-creator-copies",
	async run(ctx) {
		const counts = await checkCreatorCopies({
			apply: false,
			signal: ctx.signal,
		});
		if (counts.missing.length || counts.unclear.length) {
			ctx.log("accepted workshop items whose creator has no copy", {
				...counts,
			});
		}
		return counts;
	},
	runOnStart: true,
	schedule: "53 5 * * *", // daily 05:53 UTC
});

/**
 * Accepted items reach players, removed ones are taken out (#679): file
 * check, FastDL, the game servers' file list, the launcher pack, the shop
 * price (services/workshop/publish). An accept or a retry triggers it
 * (stream/triggers); the schedule tries again what waits or failed. Every
 * step finds what an earlier run did → idempotent.
 */
export const workshopPublish = defineJob({
	name: "workshop-publish",
	async run(ctx) {
		const counts = await runWorkshopPublishes(ctx);
		if (counts.finished > 0 || counts.reopened > 0) {
			ctx.log("published or took out workshop items", counts);
		}
		return counts;
	},
	schedule: "*/10 * * * *", // every 10 minutes
	timeoutMs: 20 * 60_000,
});

export const workshopJobs: Job[] = [
	workshopRecount,
	workshopUploadSweep,
	workshopShopListing,
	workshopItemImages,
	workshopCreatorCopies,
	workshopPublish,
];
