// Test data of the "!" marks (#1869) for the Web shots workflow, the set
// "marks" of web-shots-fixtures.mjs: a made-up player with something new or
// waiting in every section that has a mark. The pages are the live site's.
// "refetch" first; opening a section's page clears what is new there, as on
// the server. Where the live site lists the entries for everyone, the newest
// ones are the new ones, so their cards on the page are marked too.

import { newMarkSets } from "./web-shots-new-marks.mjs";

const SEEN = /^\/api\/me\/news\/seen$/;
const ids = (section, count) =>
	Array.from({ length: count }, (_, n) => `test-${section}-${n + 1}`);

const LISTS = "https://titan.tf/api";
/** The public list of a section, and the ids of its newest entries. */
const ON_PAGE = {
	battlepass: [
		"/progression/battlepass",
		({ items }) => [items.find(({ ended }) => !ended) ?? items[0]],
	],
	events: [
		"/events",
		({ live }) => live.map(({ id, parentId }) => ({ id: parentId ?? id })),
	],
	giveaways: ["/casino/giveaways", ({ items }) => items],
	shop: ["/commerce/shop/front", ({ newItems }) => newItems],
	updates: ["/updates", ({ items }) => items],
};

/** Section to live ids; a list that does not answer leaves its test ids. */
async function idsOnPage() {
	const found = await Promise.all(
		Object.entries(ON_PAGE).map(async ([section, [path, newest]]) => {
			try {
				const answer = await fetch(`${LISTS}${path}`);
				const entries = newest(await answer.json()).filter(Boolean);
				return [section, entries.map(({ id }) => id)];
			} catch {
				return [section, []];
			}
		})
	);
	return Object.fromEntries(found);
}

/** Section, how many are new, what waits. */
const NEWS = [
	["advent", 0, ["advent-door"]],
	["arcade", 0, ["farm-check-in", "farm-water", "fortune-check-in"]],
	["battlepass", 1],
	["dailies", 0, ["daily-reward"]],
	["events", 1],
	["giveaways", 1],
	["guild-contracts", 3],
	["guild-posts", 2],
	["lottery", 1],
	["messages", 2],
	["offers", 0, ["trade-offer"]],
	["outpost", 1, ["post-ending"]],
	["santa", 0, ["santa-gift"]],
	["shop", 3],
	["sold", 2],
	["updates", 1],
	["votes", 1],
	["weapon-votes", 2],
	["withdrawals", 0, ["item-offer"]],
	["workshop", 1],
];

const sectionOf = (onPage, [id, count, todo = []]) => ({
	at: new Date().toISOString(),
	claim: todo.length > 0,
	count,
	id,
	ids: [...(onPage[id] ?? []), ...ids(id, count)].slice(0, count),
	...(todo.length > 0
		? { todo: todo.map((kind) => ({ id: `test-${kind}`, kind })) }
		: {}),
});

/** The set for one signed-in test player. */
const marks = (viewer) => () => {
	const seen = new Set();
	let onPage = {};
	const news = () => ({
		off: [],
		sections: NEWS.map((one) => sectionOf(onPage, one))
			.map((one) => (seen.has(one.id) ? { ...one, count: 0, ids: [] } : one))
			.filter(({ claim, count }) => claim || count > 0),
	});
	return {
		reads: {
			"/api/core/viewer": () => viewer,
			"/api/me/news": async () => {
				onPage = await idsOnPage();
				return news();
			},
		},
		writes: [
			{
				answer: (_match, body) => {
					seen.add(body?.section);
					return news();
				},
				method: "PUT",
				path: SEEN,
			},
		],
	};
};

/** "marks", and the sets of the "New" marks beside it. */
export const markSets = (viewer) => ({
	marks: marks(viewer),
	...newMarkSets(viewer),
});
