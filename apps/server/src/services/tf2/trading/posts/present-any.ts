// Presents a post of either kind as its own API shape, for lists that mix
// listings and classifieds (bookmarks).

import type { Classified } from "@hype/contracts/tf2-trading/classified";
import type { Listing } from "@hype/contracts/tf2-trading/listing";
import type { Tf2ClassifiedDoc, Tf2ListingDoc, Tf2PostDoc } from "@hype/db";

import { presentClassified } from "../classifieds/classified-service";
import { presentListing } from "../listings/present-listing";
import type { PostContext } from "./present";

export function presentAnyPost(
	post: Tf2PostDoc,
	context: PostContext
): Classified | Listing {
	return post.kind === "listing"
		? presentListing(post as Tf2ListingDoc, context)
		: presentClassified(post as Tf2ClassifiedDoc, context);
}
