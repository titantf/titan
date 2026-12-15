// Global search sections beyond Players (legacy search.php: Servers, Items,
// Activity, Forum). Read-only lookups on other packages' models, registered
// with core's search registry so `/api/core/search` returns every section in
// the legacy order. Packages may replace a section by registering the same key.
import { cleanServerName } from "@hype/contracts/server-name";
import {
	DELETED,
	ForumThreadModel,
	GameServerModel,
	itemSearchName,
	type mongoose,
	PostModel,
	ProfileModel,
	StoreItemModel,
} from "@hype/db";

import { serverRegion } from "../servers/format";
import { liveRows } from "../servers/live-state/read";
import {
	searchBlogPosts,
	searchPatchNotes,
} from "../social/content-search-providers";
import {
	contentPreview,
	loadContentRenderContext,
} from "../social/content-text";
import {
	escapeRegex,
	registerSearchProvider,
	type SearchResult,
} from "./search";
import { phraseSearch, SEARCH_MAX_TIME_MS } from "./text-search";

async function searchServers(
	q: string,
	limit: number
): Promise<SearchResult[]> {
	const servers = await GameServerModel.find({ enabled: true })
		.select({ address: 1, alias: 1, countryId: 1, region: 1 })
		.lean();
	// Listed while the server is up (live state: A2S poller + plugin events).
	const pings = await liveRows(
		new Date(),
		servers.map((s) => s._id)
	);
	const byId = new Map(pings.map((p) => [String(p.serverId), p]));
	const needle = q.toLowerCase();
	return servers
		.flatMap((s) => {
			const ping = byId.get(String(s._id));
			if (!ping) {
				return [];
			}
			const haystack = [
				ping.hostname,
				ping.map,
				ping.mission,
				s.address,
				s.alias,
				serverRegion(s),
				s.countryId,
			]
				.join("\n")
				.toLowerCase();
			return haystack.includes(needle) ? [{ ping, server: s }] : [];
		})
		.sort(
			(a, b) =>
				b.ping.players - a.ping.players ||
				a.ping.hostname.localeCompare(b.ping.hostname)
		)
		.slice(0, limit)
		.map(({ ping, server }) => ({
			description: `${ping.players}/${ping.slots} · ${ping.map}`,
			href: `/servers/${String(server._id)}`,
			id: String(server._id),
			title: cleanServerName(ping.hostname) || server.address,
		}));
}

async function searchItems(q: string, limit: number): Promise<SearchResult[]> {
	const items = await StoreItemModel.find({
		searchName: { $regex: escapeRegex(itemSearchName("", q).trim()) },
	})
		.select({ image: 1, name: 1, quality: 1, type: 1 })
		.limit(limit)
		.lean();
	return items.map((item) => ({
		description: `${item.quality} · ${item.type}`,
		href: "/shop",
		id: String(item._id),
		...(item.image ? { image: `/assets/${item.image}` } : {}),
		title: item.name,
	}));
}

async function authorNames(
	ids: (mongoose.Types.ObjectId | null | undefined)[]
): Promise<Map<string, string>> {
	const profiles = await ProfileModel.find({
		userId: {
			$in: ids.filter((id): id is mongoose.Types.ObjectId => Boolean(id)),
		},
	})
		.select({ name: 1, userId: 1 })
		.lean();
	return new Map(profiles.map((p) => [String(p.userId), p.name ?? ""]));
}

async function searchPosts(q: string, limit: number): Promise<SearchResult[]> {
	const posts = await PostModel.find({
		$text: phraseSearch(q),
		deleted: DELETED.visible,
		kind: "user",
	})
		.sort({ createdAt: -1 })
		.maxTimeMS(SEARCH_MAX_TIME_MS)
		.select({ authorId: 1, legacyId: 1, legacyTextFixedAt: 1, message: 1 })
		.limit(limit)
		.lean();
	const [names, context] = await Promise.all([
		authorNames(posts.map((p) => p.authorId)),
		loadContentRenderContext(posts),
	]);
	return posts.map((p) => ({
		description: names.get(String(p.authorId)) || undefined,
		href: `/activity/${String(p._id)}`,
		id: String(p._id),
		title: contentPreview(p, 80, context),
	}));
}

async function searchThreads(
	q: string,
	limit: number
): Promise<SearchResult[]> {
	const threads = await ForumThreadModel.find({
		$text: phraseSearch(q),
		deleted: DELETED.visible,
	})
		.sort({ viewCount: -1 })
		.maxTimeMS(SEARCH_MAX_TIME_MS)
		.select({ authorId: 1, title: 1 })
		.limit(limit)
		.lean();
	const names = await authorNames(threads.map((t) => t.authorId));
	return threads.map((t) => ({
		description: names.get(String(t.authorId)) || undefined,
		href: `/forum/thread/${String(t._id)}`,
		id: String(t._id),
		title: t.title,
	}));
}

/** Legacy section order and limits: Servers (all live), Players 5, Items 7, Activity 7, Forum 5; then Blog 5 and Patch notes 5 (new). */
export function registerCoreSearchProviders(): void {
	registerSearchProvider({
		key: "servers",
		limit: 25,
		order: 10,
		search: searchServers,
		title: "Servers",
	});
	registerSearchProvider({
		key: "items",
		limit: 7,
		order: 30,
		search: searchItems,
		title: "Items",
	});
	registerSearchProvider({
		key: "activity",
		limit: 7,
		order: 40,
		search: searchPosts,
		title: "Activity",
	});
	registerSearchProvider({
		key: "forum",
		limit: 5,
		order: 50,
		search: searchThreads,
		title: "Forum",
	});
	registerSearchProvider({
		key: "blog",
		limit: 5,
		order: 60,
		search: searchBlogPosts,
		title: "Blog",
	});
	registerSearchProvider({
		key: "patches",
		limit: 5,
		order: 70,
		search: searchPatchNotes,
		title: "Patch notes",
	});
}

registerCoreSearchProviders();
