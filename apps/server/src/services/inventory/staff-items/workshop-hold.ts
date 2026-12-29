// The price of an item made from a Workshop submission while its sound or
// sprite is on its way to players (#679), and the request that publishes it.
// Used by every place that makes such an item: the accept, the Item Editor, the
// listing job.
import type { ShopCurrency } from "@hype/contracts/shop-currency";
import type { StaffItemValues } from "@hype/contracts/staff-item-registry";
import type { mongoose } from "@hype/db";

import {
	filesOf,
	type HeldPlace,
	requestPublish,
} from "../../workshop/publish/request";
import { itemOf } from "./workshop-place";

type ItemPrices = Pick<StaffItemValues, "currency" | "currencyPrice" | "price">;

interface FileHold {
	/** What the held price is in. */
	heldCurrency: ShopCurrency;
	/** The price the publishing sets when it is done; null = nothing held. */
	heldPrice: number | null;
	/** The uploaded picture its game files are made from; "" without one. */
	picture: string;
	/** Goes over the item's own: its price is 0 while its file is on its way. */
	prices: Partial<Pick<StaffItemValues, "currencyPrice" | "price">>;
	uploadId: mongoose.Types.ObjectId | null;
}

/**
 * An item with an uploaded sound is not for sale until players can hear it
 * (#679), nor a Trail or an Emote until they can see it (#1630): it is made
 * without a price, and the `workshop-publish` job sets the price once the files
 * are published. A price in gems (#233) is held back like one in credits.
 */
export async function holdForFiles(
	submissionId: string,
	item: Partial<ItemPrices>
): Promise<FileHold> {
	const files = await filesOf(submissionId);
	const inGems = item.currency === "gems";
	const price = (inGems ? item.currencyPrice : item.price) ?? 0;
	if (!(files.uploadId || files.picture) || price <= 0) {
		return { ...files, heldCurrency: "credits", heldPrice: null, prices: {} };
	}
	return {
		...files,
		heldCurrency: inGems ? "gems" : "credits",
		heldPrice: price,
		prices: inGems ? { currencyPrice: 0 } : { price: 0 },
	};
}

/** Whether its files have to reach players before it is sold or given. */
export const waitsForFiles = ({
	picture,
	uploadId,
}: Pick<FileHold, "picture" | "uploadId">): boolean =>
	Boolean(uploadId || picture);

/** In the transaction that made the item: publish its files. */
export async function requestItemPublish(
	session: mongoose.ClientSession,
	submissionId: string,
	{
		heldCurrency,
		heldPlace,
		heldPrice,
		picture,
		uploadId,
	}: Omit<FileHold, "prices"> & { heldPlace?: HeldPlace }
): Promise<void> {
	const itemId = await itemOf(submissionId, session);
	if (!itemId) {
		throw new Error("workshop publishing: the store item was not found");
	}
	await requestPublish(session, {
		heldCurrency,
		heldPlace,
		heldPrice,
		itemId,
		picture,
		submissionId,
		uploadId,
	});
}
