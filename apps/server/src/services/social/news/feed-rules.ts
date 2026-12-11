// What a feed must pass before staff can save it: an address the fetcher may
// reach that answers with a readable feed, no second feed with the same
// address or name, a picture stored on the site. And the profile address
// (slug) a new bot gets.
import { feedUrlKey } from "@hype/contracts/news-text";
import type { mongoose } from "@hype/db";
import { NewsBotModel, NewsFeedModel } from "@hype/db";
import { escapeRegex } from "@hype/db/lib/text";

import { SocialError } from "../errors";
import { FeedFetchError } from "./errors";
import type { FetchDeps } from "./fetch";
import { defaultFetchDeps } from "./fetch";
import { fetchFeed } from "./ingest";
import { parseHttpAddress } from "./net-guard";
import type { ParsedFeed } from "./parse-feed";

type ObjectIdT = mongoose.Types.ObjectId;

/** The fetched document of an address that passed, with its cache headers. */
export interface CheckedAddress {
	bytes: number;
	etag: string | null;
	feed: ParsedFeed;
	lastModified: string | null;
	/** The address as it will be saved (trimmed, normalised by URL). */
	url: string;
}

/**
 * Fetches the address once, under the same guard as the scheduled checks.
 * Throws `FeedFetchError` (422) with a plain reason when it fails: a new or
 * changed address must pass a test before it is saved.
 */
export async function checkAddress(
	raw: string,
	deps: FetchDeps = defaultFetchDeps
): Promise<CheckedAddress> {
	const url = parseHttpAddress(raw.trim()).href;
	const res = await fetchFeed(url, { deps });
	if (res.notModified) {
		// Only a conditional request should get a 304, and this one was not.
		throw new FeedFetchError("NOT_A_FEED", "The source sent no feed.");
	}
	return {
		bytes: res.bytes,
		etag: res.etag,
		feed: res.feed,
		lastModified: res.lastModified,
		url,
	};
}

/** 409 when another feed reads the same address or its bot has the same name. */
export async function assertUnique(
	draft: { name: string; url: string },
	exceptFeedId?: ObjectIdT
): Promise<void> {
	const others = await NewsFeedModel.find(
		exceptFeedId ? { _id: { $ne: exceptFeedId } } : {}
	)
		.select("botId url")
		.lean();
	const key = feedUrlKey(draft.url);
	if (others.some((f) => feedUrlKey(f.url) === key)) {
		throw new SocialError(409, "DUPLICATE_FEED", "This feed is already added.");
	}
	const sameName = await NewsBotModel.exists({
		_id: { $in: others.map((f) => f.botId) },
		name: { $options: "i", $regex: `^${escapeRegex(draft.name.trim())}$` },
	});
	if (sameName) {
		throw new SocialError(409, "DUPLICATE_NAME", "Another feed has this name.");
	}
}

const NON_WORD = /[^a-z0-9]+/gu;
const EDGE_HYPHENS = /^-+|-+$/gu;
const MARKS = /[̀-ͯ]/gu;
/** Longest base of a profile address; a number may follow. */
const SLUG_BASE_MAX = 40;

/** "TF2 Blog News!" is "tf2-blog-news". */
export function slugBase(name: string): string {
	const base = name
		.normalize("NFKD")
		.replace(MARKS, "")
		.toLowerCase()
		.replace(NON_WORD, "-")
		.replace(EDGE_HYPHENS, "")
		.slice(0, SLUG_BASE_MAX)
		.replace(EDGE_HYPHENS, "");
	return base || "news-bot";
}

/** A profile address no bot has (ended bots keep theirs). */
export async function freeSlug(name: string): Promise<string> {
	const base = slugBase(name);
	const taken = new Set(
		(
			await NewsBotModel.find({
				slug: { $regex: `^${escapeRegex(base)}(-\\d+)?$` },
			})
				.select("slug")
				.lean()
		).map((b) => b.slug)
	);
	if (!taken.has(base)) {
		return base;
	}
	let n = 2;
	while (taken.has(`${base}-${n}`)) {
		n += 1;
	}
	return `${base}-${n}`;
}
