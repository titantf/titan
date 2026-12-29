// The sections of the global search beyond Players, registered with core's
// search registry so `/api/core/search` returns every one of them. Here: the
// ones that read live state or text (servers, activity, forum, blog, patch
// notes). What is found by its name alone is in ./search-sources-*.ts.
import { plainPlayerName } from "@hype/contracts/colour-codes";
import { MATCH, matchScore } from "@hype/contracts/search-rank";
import { cleanServerName } from "@hype/contracts/server-name";
import {
	DELETED,
	ForumThreadModel,
	GameServerModel,
	type mongoose,
	PostModel,
	ProfileModel,
} from "@hype/db";

import { serverRegion } from "../servers/format";
import { liveRows } from "../servers/live-state/read";
import { blockedIdsOf, notByBlocked } from "../social/block-checks";
import {
	searchBlogPosts,
	searchPatchNotes,
} from "../social/content-search-providers";
import {
	contentPreview,
	loadContentRenderContext,
} from "../social/content-text";
import { searchTopics } from "../support/topic-list";
// The Players section ranked for the viewer (#1056).
import "../social/player-suggestions";
import { registerSearchProvider, type SearchResult } from "./search";
import { scoreLess } from "./search-names";
// Everything found by its name: items, maps, guilds, events, help (#819).
import "./search-sources-community";
import "./search-sources-game";
import { phraseSearch, SEARCH_MAX_TIME_MS } from "./text-search";

const SERVER_COST = 6;
const FORUM_COST = 8;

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
			const words = [
				ping.map,
				ping.mission,
				s.address,
				s.alias,
				serverRegion(s),
				s.countryId,
			].flatMap((word) => word || []);
			const title = cleanServerName(ping.hostname) || s.address;
			const found =
				matchScore(q, title, words) ||
				([ping.hostname, ...words].join("\n").toLowerCase().includes(needle)
					? MATCH.text
					: 0);
			return found > 0
				? [{ ping, score: scoreLess(found, SERVER_COST), server: s, title }]
				: [];
		})
		.sort(
			(a, b) =>
				// By how well it fits, in steps; the fullest of them first.
				Math.round(b.score / 10) - Math.round(a.score / 10) ||
				b.ping.players - a.ping.players ||
				a.ping.hostname.localeCompare(b.ping.hostname)
		)
		.slice(0, limit)
		.map(({ ping, score, server, title }) => ({
			description: `${ping.players}/${ping.slots} · ${ping.map}`,
			href: `/servers/${String(server._id)}`,
			id: String(server._id),
			score,
			title,
		}));
}

/** The authors' names as a reader sees them, without colour codes. */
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
	return new Map(
		profiles.map((p) => [String(p.userId), plainPlayerName(p.name)])
	);
}

/** Posts, without those by players the viewer blocked. */
async function searchPosts(
	q: string,
	limit: number,
	viewerId: string | null
): Promise<SearchResult[]> {
	const posts = await PostModel.find({
		$text: phraseSearch(q),
		deleted: DELETED.visible,
		kind: "user",
		...notByBlocked("authorId", await blockedIdsOf(viewerId)),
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

/** Threads, without those by players the viewer blocked, as in the forum. */
async function searchThreads(
	q: string,
	limit: number,
	viewerId: string | null
): Promise<SearchResult[]> {
	const threads = await ForumThreadModel.find({
		$text: phraseSearch(q),
		deleted: DELETED.visible,
		...notByBlocked("authorId", await blockedIdsOf(viewerId)),
	})
		.sort({ viewCount: -1 })
		.maxTimeMS(SEARCH_MAX_TIME_MS)
		.select({ archivedAt: 1, authorId: 1, title: 1 })
		.limit(limit)
		.lean();
	const names = await authorNames(threads.map((t) => t.authorId));
	return threads.map((t) => ({
		// Archived threads (#451) stay findable, marked as such (#1234).
		description:
			[t.archivedAt ? "Archived" : "", names.get(String(t.authorId))]
				.filter(Boolean)
				.join(" · ") || undefined,
		href: `/forum/thread/${String(t._id)}`,
		id: String(t._id),
		score: scoreLess(matchScore(q, t.title), FORUM_COST),
		title: t.title,
	}));
}

/** The sections that ask the database for each search; posts match in their text. */
export function registerCoreSearchProviders(): void {
	registerSearchProvider({
		key: "servers",
		limit: 25,
		order: 10,
		search: searchServers,
		title: "Servers",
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
		key: "support-topics",
		limit: 5,
		order: 52,
		search: searchTopics,
		title: "Support topics",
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
