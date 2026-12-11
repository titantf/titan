// Which feed items a bot has already handled. An item is known when its own
// id (guid / Atom id) OR its link was seen before, so a feed that changes one
// of the two (a new guid scheme, tracking parameters) does not post twice.
// Keys are hashed: fixed length, no feed text in an index.
import { createHash } from "node:crypto";
import type { mongoose } from "@hype/db";
import { NewsSeenModel } from "@hype/db";

import type { ParsedItem } from "./parse-feed";

const TRAILING_SLASHES_RE = /\/+$/u;

const TRACKING =
	/^(?:[Uu][Tt][Mm]_[A-Za-z]+|[Ff][Bb][Cc][Ll][Ii][Dd]|[Gg][Cc][Ll][Ii][Dd]|[Mm][Cc]_[Cc][Ii][Dd]|[Mm][Cc]_[Ee][Ii][Dd]|[Rr][Ee][Ff]|[Rr][Ee][Ff]_[Ss][Rr][Cc])$/u;

/**
 * One spelling per address: lower-case scheme and host, no default port, no
 * fragment, no tracking parameters, no trailing slash on the path.
 */
export function normaliseLink(link: string): string {
	try {
		const url = new URL(link);
		url.hash = "";
		for (const key of [...url.searchParams.keys()]) {
			if (TRACKING.test(key)) {
				url.searchParams.delete(key);
			}
		}
		url.searchParams.sort();
		const path =
			url.pathname.length > 1
				? url.pathname.replace(TRAILING_SLASHES_RE, "")
				: url.pathname;
		return `${url.protocol}//${url.host.toLowerCase()}${path}${url.search}`;
	} catch {
		return link.trim();
	}
}

const sha = (value: string) => createHash("sha256").update(value).digest("hex");

/** The keys an item is known by: its id (when it has one) and its link. */
export function itemKeys(item: Pick<ParsedItem, "guid" | "link">): string[] {
	const keys = [`l:${sha(normaliseLink(item.link))}`];
	const guid = item.guid.trim();
	if (guid) {
		keys.unshift(`g:${sha(guid)}`);
	}
	return keys;
}

/** Keys of `items` this bot has seen, as a set. */
export async function seenKeys(
	botId: mongoose.Types.ObjectId,
	items: readonly Pick<ParsedItem, "guid" | "link">[]
): Promise<Set<string>> {
	const keys = items.flatMap(itemKeys);
	if (keys.length === 0) {
		return new Set();
	}
	const docs = await NewsSeenModel.find({ botId, key: { $in: keys } })
		.select("key")
		.lean();
	return new Set(docs.map((d) => d.key));
}

export const isSeen = (
	item: Pick<ParsedItem, "guid" | "link">,
	seen: Set<string>
) => itemKeys(item).some((k) => seen.has(k));

/**
 * Marks items seen without posting them (first check of a feed, items over
 * a cap, stale items). Duplicates are fine: the unique index keeps one.
 */
export async function markSeen(
	botId: mongoose.Types.ObjectId,
	items: readonly Pick<ParsedItem, "guid" | "link">[],
	session?: mongoose.ClientSession
): Promise<void> {
	const keys = [...new Set(items.flatMap(itemKeys))];
	if (keys.length === 0) {
		return;
	}
	await NewsSeenModel.bulkWrite(
		keys.map((key) => ({
			updateOne: {
				filter: { botId, key },
				update: { $setOnInsert: { botId, createdAt: new Date(), key } },
				upsert: true,
			},
		})),
		{ ordered: false, ...(session ? { session } : {}) }
	);
}
