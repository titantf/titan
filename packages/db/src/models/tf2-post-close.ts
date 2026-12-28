// How a TF2 post closed (#1373), added to the post schema of
// ./tf2-trading.ts. Nothing here has a default, so posts written before
// these fields existed read the same.

import {
	POST_CLOSE_REASONS,
	type PostCloseReason,
} from "@hype/contracts/tf2-trading/posts";
import {
	SOLD_VIA,
	SOLD_VIA_TEXT_MAX,
	type SoldVia,
} from "@hype/contracts/trade-close";
import type { Schema } from "mongoose";

export interface PostCloseFields {
	/** owner: closed by its trader; items_gone: by the listings sweep. */
	closedReason?: PostCloseReason;
	/** When the listings sweep last looked at the trader's backpack. */
	itemsCheckedAt?: Date;
	/**
	 * When Steam first showed none of the haves in the backpack. A later read
	 * that agrees closes the listing; one that disagrees clears this.
	 */
	itemsGoneAt?: Date;
	/**
	 * When Steam first showed some of the haves missing, but not all. Auto-bump
	 * waits until a read shows every one again (#3965).
	 */
	itemsMissingAt?: Date;
	/** The trader's answer to "Where did it sell?", when they gave one. */
	soldVia?: SoldVia;
	/** Their words when the answer is "other". */
	soldViaText?: string;
}

/** Adds the fields above and the two indexes that read them. */
export function withPostClose(schema: Schema): void {
	schema.add({
		closedReason: { enum: POST_CLOSE_REASONS, type: String },
		itemsCheckedAt: { type: Date },
		itemsGoneAt: { type: Date },
		itemsMissingAt: { type: Date },
		soldVia: { enum: SOLD_VIA, type: String },
		soldViaText: { maxlength: SOLD_VIA_TEXT_MAX, type: String },
	});
	// Key order matters, so both are built from lists.
	// The sweep: live listings, the longest unchecked first.
	schema.index(
		Object.fromEntries([
			["kind", 1],
			["status", 1],
			["itemsCheckedAt", 1],
		])
	);
	// The admin counts: what closed since a date.
	schema.index(
		Object.fromEntries([
			["status", 1],
			["closedAt", -1],
		])
	);
}
