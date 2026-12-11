// Shared by the suites of the routes every post has (posts-*.routes.test.ts)
// and of the comment routes (comments-*.routes.test.ts): both kinds of post
// under their API paths, each with its contract schemas, and the requests
// those suites send.
import type {
	Classified,
	ClassifiedCreated,
} from "@hype/contracts/tf2-trading/classified";
import {
	classifiedPageSchema,
	classifiedSchema,
} from "@hype/contracts/tf2-trading/classified";
import type {
	CommentPage,
	TradeComment,
} from "@hype/contracts/tf2-trading/comments";
import type { Listing } from "@hype/contracts/tf2-trading/listing";
import {
	listingPageSchema,
	listingSchema,
} from "@hype/contracts/tf2-trading/listing";
import type { ReportTargetKind } from "@hype/contracts/tf2-trading/moderation";
import type { ZodType } from "zod";
import type { CallOptions, SessionUser } from "./kit";
import {
	board,
	call,
	expectShape,
	nextAssetId,
	offerLink,
	ok,
	postBuyOrder,
	postComment,
	postListing,
	postPath,
	scattergun,
} from "./kit";

/** The two kinds of post, by the path segment they are mounted under. */
export const KINDS = ["listings", "classifieds"] as const;
export type KindPath = (typeof KINDS)[number];

export type AnyPost = Listing | Classified;

export interface AnyPage {
	items: AnyPost[];
	nextCursor: string | null;
}

interface KindSpec {
	page: ZodType<AnyPage>;
	schema: ZodType<AnyPost>;
	/** The post kind as reports and the database name it. */
	targetKind: Exclude<ReportTargetKind, "comment">;
}

const KIND_SPECS: Readonly<Record<KindPath, KindSpec>> = {
	classifieds: {
		page: classifiedPageSchema,
		schema: classifiedSchema,
		targetKind: "classified",
	},
	listings: {
		page: listingPageSchema,
		schema: listingSchema,
		targetKind: "listing",
	},
};

/** The kind of post (`listing`, `classified`) mounted under `kind`. */
export const targetKindOf = (kind: KindPath): KindSpec["targetKind"] =>
	KIND_SPECS[kind].targetKind;

/** Asserts `body` is exactly one post of `kind` as its contract defines it. */
export const expectPost = (kind: KindPath, body: unknown): AnyPost =>
	expectShape(KIND_SPECS[kind].schema, body);

/** Asserts `body` is exactly a cursor page of posts of `kind`. */
export const expectPostPage = (kind: KindPath, body: unknown): AnyPage =>
	expectShape(KIND_SPECS[kind].page, body);

/** A path segment that is not a valid id. */
export const BAD_ID = "not-an-id";

let addressSeq = 0;
/**
 * A client address (TEST-NET-2) no other request of the suite uses, for a
 * signed-out reader whose read window a test uses up.
 */
export const freshAddress = (): string => {
	addressSeq += 1;
	return `198.51.100.${addressSeq}`;
};

/**
 * A fresh post of `kind` by `owner`: a listing of one Scattergun, or a buy
 * order for a Team Captain (no backpack item behind it).
 */
export const newPost = (
	kind: KindPath,
	owner: SessionUser
): Promise<AnyPost> =>
	kind === "listings" ? postListing(owner) : postBuyOrder(owner);

/** Posts a sell order of one fresh Scattergun put into the owner's backpack. */
export async function postSellOrder(owner: SessionUser): Promise<Classified> {
	const assetId = nextAssetId();
	board.setBackpack(owner.steamId, [scattergun(assetId)]);
	const res = await call("POST", "/classifieds", owner, {
		body: {
			assetId,
			intent: "sell",
			price: { keys: 2, scrap: 0 },
			tradeOfferUrl: offerLink(owner.steamId),
		},
	});
	return (await ok<ClassifiedCreated>(res, 201)).order;
}

/**
 * A fresh post of `kind` with an item from the owner's backpack behind it (a
 * listing, or a sell order): bumping it checks the item is still owned.
 */
export const newItemPost = (
	kind: KindPath,
	owner: SessionUser
): Promise<AnyPost> =>
	kind === "listings" ? postListing(owner) : postSellOrder(owner);

/** A request to one post: `suffix` follows its path ("/close", "/comments"). */
export const onPost = (
	method: string,
	kind: KindPath,
	post: { id: string },
	user: SessionUser | null,
	suffix = "",
	options: CallOptions = {}
): Promise<Response> =>
	call(method, `${postPath(post, kind)}${suffix}`, user, options);

/** One post as `reader` (signed out by default) reads it. */
export const readPost = async (
	kind: KindPath,
	post: { id: string },
	reader: SessionUser | null = null
): Promise<AnyPost> => ok<AnyPost>(await onPost("GET", kind, post, reader));

/** The thread under a post as `reader` (signed out by default) reads it. */
export const threadPage = async (
	kind: KindPath,
	post: { id: string },
	reader: SessionUser | null = null,
	query = ""
): Promise<CommentPage> =>
	ok<CommentPage>(await onPost("GET", kind, post, reader, `/comments${query}`));

/** A post of `kind` by `owner` with one comment by `author` under it. */
export async function postWithComment(
	kind: KindPath,
	owner: SessionUser,
	author: SessionUser
): Promise<{ comment: TradeComment; post: AnyPost }> {
	const post = await newPost(kind, owner);
	const comment = await postComment(author, post, undefined, kind);
	return { comment, post };
}

/** A comment's own API path: /comments/:id. */
export const commentPath = (comment: { id: string }): string =>
	`/comments/${comment.id}`;
