// Reading public support topics (#166): the list with its search, one topic,
// and the site search. Everything here reads `support_topics` alone, never the
// tickets, and lists only what PUBLIC_TOPIC lets through; one topic that is
// not public is answered to its owner and staff, and is a 404 for anyone else.
import { hasRole } from "@hype/auth";
import { MATCH, matchScore } from "@hype/contracts/search-rank";
import type {
	PublicTopicCategory,
	TopicDetail,
	TopicList,
	TopicListItem,
} from "@hype/contracts/support-topics";
import { PUBLIC_TOPIC, type SupportTopic, SupportTopicModel } from "@hype/db";
import { parsePage } from "@hype/db/lib/pagination";

import {
	LIST_SEARCH_MAX_TIME_MS,
	rowWordsFilter,
	searchWords,
	underSearchCap,
} from "../core/list-search";
import type { SearchResult } from "../core/search";
import { scoreLess } from "../core/search-names";
import { SEARCH_MAX_TIME_MS } from "../core/text-search";
import { pageCommentCounts } from "../social/page-counts";
import { renderTicketMarkdown, ticketText } from "./content";
import { embedExcerpt } from "./discord";
import { supportNotFound } from "./errors";
import type { ObjectIdType } from "./mongo";
import { loadPeople, type PersonSummary, personOrUnknown } from "./people";
import type { Actor } from "./tickets";
import { topicState } from "./topics";

const SEARCH_FIELDS = ["title", "category", "posts.message"] as const;
/** What a search page of the site is told about: a topic costs a little. */
const TOPIC_COST = 8;
/** Newest matches the site search ranks. */
const SEARCH_POOL = 50;
const EXCERPT_LENGTH = 200;

type TopicRow = Pick<
	SupportTopic,
	"category" | "locked" | "number" | "title"
> & {
	createdAt: Date;
	posts?: { staff?: boolean | null }[];
	userId: ObjectIdType;
};

const LIST_FIELDS = {
	category: 1,
	createdAt: 1,
	locked: 1,
	number: 1,
	"posts.staff": 1,
	title: 1,
	userId: 1,
} as const;

const toItem = (
	row: TopicRow,
	people: Map<string, PersonSummary>
): Omit<TopicListItem, "commentCount"> => ({
	answered: (row.posts ?? []).some((post) => post.staff === true),
	author: personOrUnknown(people, row.userId),
	category: row.category,
	createdAt: row.createdAt.toISOString(),
	locked: row.locked === true,
	number: row.number,
	title: row.title,
});

/**
 * Public topics, newest first. `q` keeps those whose title, category, number
 * or public messages hold every word.
 */
export async function listTopics(query: {
	category?: PublicTopicCategory;
	limit?: number;
	page?: number;
	q?: string;
}): Promise<TopicList> {
	const { page, limit, skip } = parsePage(query, { defaultLimit: 25 });
	const words = searchWords(query.q);
	const filter = {
		...PUBLIC_TOPIC,
		...(query.category ? { category: query.category } : {}),
		...rowWordsFilter(words, { fields: SEARCH_FIELDS, numberField: "number" }),
	};
	const [rows, total] = await underSearchCap(words, () =>
		Promise.all([
			SupportTopicModel.find(filter, LIST_FIELDS)
				.sort({ createdAt: -1, _id: -1 })
				.skip(skip)
				.limit(limit)
				.maxTimeMS(LIST_SEARCH_MAX_TIME_MS)
				.lean<TopicRow[]>(),
			SupportTopicModel.countDocuments(filter).maxTimeMS(
				LIST_SEARCH_MAX_TIME_MS
			),
		])
	);
	const [people, comments] = await Promise.all([
		loadPeople(
			rows.map((row) => row.userId),
			{ forPublic: true }
		),
		pageCommentCounts(
			"topic",
			rows.map((row) => String(row.number))
		),
	]);
	return {
		items: rows.map((row) => ({
			...toItem(row, people),
			commentCount: comments.get(String(row.number)) ?? 0,
		})),
		limit,
		page,
		pages: Math.max(1, Math.ceil(total / limit)),
		total,
	};
}

/** One topic. A staff answer shows as staff, never as the person. */
export async function getTopic(
	number: number,
	viewer: Pick<Actor, "role" | "userId"> | null
): Promise<TopicDetail> {
	const topic = await SupportTopicModel.findOne({ number }).lean<
		SupportTopic & TopicRow
	>();
	const state = topic && topicState(topic);
	const readable =
		state?.visibility === "public" ||
		(topic &&
			viewer &&
			(String(topic.userId) === viewer.userId || hasRole(viewer.role, "mod")));
	if (!(topic && state && readable)) {
		throw supportNotFound("This topic does not exist.");
	}
	const people = await loadPeople([topic.userId], { forPublic: true });
	const [first] = topic.posts;
	return {
		...toItem(topic, people),
		...state,
		excerpt: first
			? embedExcerpt(ticketText(first.message, first.sentAt), EXCERPT_LENGTH)
			: "",
		posts: topic.posts.map((post) => ({
			createdAt: post.sentAt.toISOString(),
			html: renderTicketMarkdown(post.message, post.sentAt),
			staff: post.staff === true,
		})),
	};
}

/** Public topics for the site search, the best title first. */
export async function searchTopics(
	q: string,
	limit: number
): Promise<SearchResult[]> {
	const words = searchWords(q);
	if (words.length === 0) {
		return [];
	}
	const rows = await SupportTopicModel.find(
		{
			...PUBLIC_TOPIC,
			...rowWordsFilter(words, {
				fields: SEARCH_FIELDS,
				numberField: "number",
			}),
		},
		{ category: 1, number: 1, title: 1 }
	)
		.sort({ createdAt: -1, _id: -1 })
		.limit(SEARCH_POOL)
		.maxTimeMS(SEARCH_MAX_TIME_MS)
		.lean<Pick<SupportTopic, "category" | "number" | "title">[]>();
	return rows
		.map((row) => ({
			description: row.category,
			href: `/support/topics/${row.number}`,
			id: String(row.number),
			score: scoreLess(matchScore(q, row.title) || MATCH.text, TOPIC_COST),
			title: row.title,
		}))
		.sort((a, b) => b.score - a.score)
		.slice(0, limit);
}
