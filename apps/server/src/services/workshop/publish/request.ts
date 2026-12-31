// Asking for an accepted item to be published, or taken out again (#679).
// Written in the transaction of the accept, close or delete itself, so the
// `workshop-publish` job (./run) never misses one. Asking twice is one row.
import type { ShopCurrency } from "@hype/contracts/shop-currency";
import {
	type DesignerKindId,
	designerKind,
} from "@hype/contracts/workshop-designer";
import { WORKSHOP_PUBLISH_STEPS } from "@hype/contracts/workshop-publish";
import {
	type mongoose,
	type WorkshopDesign,
	WorkshopDesignModel,
	WorkshopPublishModel,
	type WorkshopPublishRow,
	WorkshopUploadModel,
} from "@hype/db";

import type { ClientSession, ObjectId } from "../common";
import { LIVE } from "../uploads";

type Id = ObjectId | string;

/** Every step from the start, for a new request on the same row. */
const freshStart = (now: Date) => ({
	attempts: 0,
	checkedAt: null,
	open: true,
	requestedAt: now,
	steps: Object.fromEntries(
		WORKSHOP_PUBLISH_STEPS.map((id) => [
			id,
			{ at: null, message: "", state: "pending" },
		])
	),
});

/** What a submission's game files are made from. */
interface SubmittedFiles {
	/** The uploaded picture of a Trail or an Emote (32 hex digits), or "". */
	picture: string;
	/** The uploaded sound; null for an item without one. */
	uploadId: mongoose.Types.ObjectId | null;
}

/** A Badge has a picture too, but no file in the game. */
const drawnFile = ({
	kind,
	picture,
}: Pick<WorkshopDesign, "kind" | "picture">): string =>
	designerKind(kind as DesignerKindId).picture?.folder ? picture : "";

/**
 * The sound or picture sent with a submission. A picture that staff removed
 * is still named: its item is then not published and stays without a price.
 */
export async function filesOf(submissionId: Id): Promise<SubmittedFiles> {
	const design = await WorkshopDesignModel.findOne(
		{ workshopId: submissionId },
		{ kind: 1, picture: 1, uploadId: 1 }
	).lean<Pick<WorkshopDesign, "kind" | "picture" | "uploadId">>();
	const upload = design?.uploadId
		? await WorkshopUploadModel.exists({ ...LIVE, _id: design.uploadId })
		: null;
	return {
		picture: design ? drawnFile(design) : "",
		uploadId: upload ? (design?.uploadId ?? null) : null,
	};
}

/** What the accept made but keeps closed until the files are out. */
export type HeldPlace = Pick<WorkshopPublishRow, "endedOffer" | "endedReward">;

export interface PublishRequest extends SubmittedFiles {
	/** What the price kept back is in. */
	heldCurrency: ShopCurrency;
	/** Its offer or reward that waits; unset when nothing does. */
	heldPlace?: HeldPlace;
	/** Shop price kept back until the file is out; null when it is on sale. */
	heldPrice: number | null;
	itemId: Id;
	submissionId: Id;
}

/** An accept: publish the item. One that is published or on its way stays. */
export async function requestPublish(
	session: ClientSession,
	{
		heldCurrency,
		heldPlace,
		heldPrice,
		itemId,
		picture,
		submissionId,
		uploadId,
	}: PublishRequest
): Promise<void> {
	const now = new Date();
	const again = await WorkshopPublishModel.updateOne(
		{ submissionId, wanted: "removed" },
		{
			$set: {
				...freshStart(now),
				...heldPlace,
				itemId,
				picture,
				uploadId,
				wanted: "published",
			},
		},
		{ session }
	);
	if (again.matchedCount > 0) {
		return;
	}
	await WorkshopPublishModel.updateOne(
		{ submissionId },
		{
			$setOnInsert: {
				...freshStart(now),
				...heldPlace,
				heldCurrency,
				heldPrice,
				itemId,
				picture,
				uploadId,
				wanted: "published",
			},
		},
		{ session, upsert: true }
	);
}

/** A close or delete: take out what was published. Nothing was: no-op. */
export async function requestRemoval(
	session: ClientSession,
	submissionId: Id
): Promise<void> {
	await WorkshopPublishModel.updateOne(
		{ submissionId, wanted: "published" },
		{ $set: { ...freshStart(new Date()), wanted: "removed" } },
		{ session }
	);
}
