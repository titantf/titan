// One open Outpost listing in full, for the details menu of `!outpost` and
// `!trade` (#1379). A listing that is closed, hidden or sold out answers 404.
import type { Tf2ListingDoc } from "@hype/db";
import type { OutpostKind, OutpostListingResponse } from "@hype/game-contract";

import { HttpError } from "../../../lib/http";
import { findPostByRef, toPostView } from "../../market/trade-post-views";
import { presentListing } from "../../tf2/trading/listings/present-listing";
import { isLive, loadVisiblePost } from "../../tf2/trading/posts/post-store";
import { presentOne } from "../../tf2/trading/posts/present";
import { seconds, soldOut, tf2Head, titanHead } from "./outpost";
import { type Sides, sideView, tf2Sides, titanSides } from "./side";

const closed = () =>
	new HttpError(404, "NOT_FOUND", "This listing is no longer open.");

const views = ({ has, wants }: Sides) => ({
	has: sideView(has),
	wants: sideView(wants),
});

async function titanListing(id: string): Promise<OutpostListingResponse> {
	const post = await findPostByRef(id);
	if (post?.status !== "open") {
		throw closed();
	}
	const view = await toPostView(post, null);
	if (soldOut(view)) {
		throw closed();
	}
	return {
		...titanHead(view),
		...views(titanSides(view)),
		postedAt: seconds(view.createdAt),
	};
}

async function tf2Listing(id: string): Promise<OutpostListingResponse> {
	const post = await loadVisiblePost<Tf2ListingDoc>("listing", id, null);
	if (!isLive(post)) {
		throw closed();
	}
	const listing = await presentOne(post, presentListing, null);
	return {
		...tf2Head(listing),
		...views(tf2Sides(listing)),
		postedAt: seconds(listing.createdAt),
	};
}

export const outpostListing = (
	kind: OutpostKind,
	id: string
): Promise<OutpostListingResponse> =>
	kind === "tf2" ? tf2Listing(id) : titanListing(id);
