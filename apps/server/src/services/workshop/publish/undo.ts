// Taking a published item out again (#679), after its submission was closed
// or deleted. Only what the row says this job made is removed: its own pack
// entry, its own list entry, the files that carry its name. The store item
// is retired, not deleted: copies players own stay theirs. Its own Supply
// Store offer ends; orders players paid for are still delivered. Its own
// battle pass reward leaves the pass. Every step finds nothing to do when it
// runs again.
import {
	GameContentFileModel,
	StoreItemModel,
	SupplyOfferModel,
	WorkshopPlacementModel,
} from "@hype/db";

import { endOffer } from "../../commerce/supply/offer-admin";
import { packFiles, patchPack } from "../../content/patch";
import { setStaffItemRetired } from "../../inventory/staff-items/lifecycle";
import { takeOwnReward } from "./pass-reward";
import { rowFiles } from "./row-files";
import {
	done,
	ownerOf,
	type PublishRun,
	type PublishStep,
	packTarget,
	publishActor,
} from "./steps";
import { bucketFor, fastdlKey, LAUNCHER_PACK } from "./targets";

const RETIRE_REASON = "Its Workshop submission was removed";

/**
 * Ends the Supply Store offer the accept made. It was made with the item, so
 * it is the item's first; offers staff made with the item later stay theirs.
 */
async function endOwnOffer(run: PublishRun): Promise<void> {
	const { itemId, submissionId } = run.row;
	const placed = await WorkshopPlacementModel.exists({
		destination: "supply",
		placedAt: { $ne: null },
		submissionId,
	});
	if (!placed) {
		return;
	}
	const offer = await SupplyOfferModel.findOne(
		{ "items.itemId": itemId },
		{ endsAt: 1 }
	)
		.sort({ _id: 1 })
		.lean();
	if (!offer || (offer.endsAt && offer.endsAt <= new Date())) {
		return;
	}
	await run.save({
		endedOffer: { endsAt: offer.endsAt ?? null, offerId: offer._id },
	});
	await endOffer(
		{ actor: await publishActor(), isRoot: true },
		String(offer._id),
		RETIRE_REASON
	);
}

export const undoShop: PublishStep = async (run) => {
	await endOwnOffer(run);
	await takeOwnReward(run, publishActor, RETIRE_REASON);
	const { itemId } = run.row;
	const item = await StoreItemModel.findById(itemId, {
		retiredAt: 1,
	}).lean<{ retiredAt?: Date | null }>();
	if (!item) {
		return done("The store item is gone.");
	}
	if (!item.retiredAt) {
		await run.save({ retired: true });
		await setStaffItemRetired(
			await publishActor(),
			String(itemId),
			true,
			RETIRE_REASON
		);
	}
	return done("Retired: not sold any more, copies players own stay.");
};

export const undoLauncher: PublishStep = async (run) => {
	const mine = rowFiles(run.row);
	for (const { ownedField, path, sha256 } of mine.filter((f) => f.owned)) {
		// biome-ignore lint/performance/noAwaitInLoops: each one changes the same pack
		await patchPack(LAUNCHER_PACK, { remove: { path, sha256 } });
		await run.save({ [ownedField]: false });
	}
	if (run.row.launcherAt) {
		const files = (await packFiles(LAUNCHER_PACK)) ?? [];
		const bucket = bucketFor("launcher");
		await Promise.all(
			mine.map(({ path, sha256 }) =>
				bucket.removeOwn(packTarget(files, path, sha256).key, ownerOf(run.row))
			)
		);
		await run.save({ launcherAt: null });
	}
	return done("Out of the launcher pack.");
};

export const undoServers: PublishStep = async ({ row }) => {
	// Also without a path: the row's own id is only ever its own entry.
	await GameContentFileModel.deleteMany({
		_id: { $in: [row._id, ...rowFiles(row).map((file) => file.entryId)] },
	});
	return done("Out of the game servers' file list.");
};

export const undoFastdl: PublishStep = async (run) => {
	if (run.row.fastdlAt) {
		const bucket = bucketFor("fastdl");
		await Promise.all(
			rowFiles(run.row).map(({ path }) =>
				bucket.removeOwn(fastdlKey(path), ownerOf(run.row))
			)
		);
		await run.save({ fastdlAt: null });
	}
	return done("Removed. Caches can keep a copy for up to 7 days.");
};
