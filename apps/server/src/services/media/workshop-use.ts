// A player's picture inside a Workshop item (#1630): an accepted nameplate,
// avatar frame, trail, emote or badge shows its maker's upload to everyone who
// holds a copy. Like the sound file of a Workshop item, the picture stays with
// the item: its maker cannot take it away, also not by deleting their account.
// Staff still can, and then it is gone everywhere: every copy draws the same
// file, and the game files made from it are taken out again.
import { madePrefix } from "@hype/contracts/flair-piece-id";
import { siteItemFunction } from "@hype/contracts/site-items";
import {
	type mongoose,
	StoreItemModel,
	type WorkshopDesign,
	WorkshopDesignModel,
	WorkshopSubmissionModel,
} from "@hype/db";

import { requestRemoval } from "../workshop/publish/request";
import { UPLOADS_PREFIX } from "./storage";

/** The kinds that can hold a picture; a name style has none. */
const PICTURE_KINDS = ["frame", "nameplate"] as const;

/** The submissions whose Item Designer picture is the upload `id`. */
async function madeFrom(id: string): Promise<WorkshopDesign["workshopId"][]> {
	const designs = await WorkshopDesignModel.find(
		{ picture: id },
		{ workshopId: 1 }
	).lean<Pick<WorkshopDesign, "workshopId">[]>();
	return designs.map((design) => design.workshopId);
}

/**
 * Does an accepted item, or one that staff can still accept, show the upload
 * `id` (32 hex digits)? A look's whole design is in the item's function; the
 * picture of a trail, an emote or a badge is the item's own.
 */
export async function shownInWorkshop(id: string): Promise<boolean> {
	const looks = PICTURE_KINDS.map(
		(kind) =>
			new RegExp(
				`^${siteItemFunction({ id: madePrefix(kind), source: "flair" })}.*${id}`
			)
	);
	// A moving picture is stored as GIF or WebP (./uploads keysOf).
	const picture = new RegExp(`/${UPLOADS_PREFIX}${id}\\.(?:webp|gif)$`);
	const made = await madeFrom(id);
	const [item, sent] = await Promise.all([
		StoreItemModel.exists({
			$or: [...looks.map((look) => ({ function: look })), { image: picture }],
		}),
		WorkshopSubmissionModel.exists({
			$or: [
				...looks.map((look) => ({ itemFunction: look })),
				{ _id: { $in: made } },
				{ itemImage: picture },
			],
			deleted: { $ne: true },
			// A closed one can no longer become an item.
			result: { $nin: ["closed", "closed_mod"] },
			type: "Item",
		}),
	]);
	return Boolean(item ?? sent);
}

/**
 * Staff removed the upload `id`: take the game files made from it out again.
 * The item is retired with them, like after its submission is closed.
 */
export async function takeOutOfGame(
	session: mongoose.ClientSession,
	id: string
): Promise<void> {
	for (const submissionId of await madeFrom(id)) {
		// biome-ignore lint/performance/noAwaitInLoops: one session runs one write at a time
		await requestRemoval(session, submissionId);
	}
}
