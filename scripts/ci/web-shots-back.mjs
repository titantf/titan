// Test data of an answer given on one page and seen on the list after Back
// (#3072, #3073, #3074, #3075) for the Web shots workflow, the set
// "back-answers" of web-shots-fixtures.mjs: a made-up player stars and votes on
// a workshop item (/workshop), registers for an event (/events), votes in a
// closed vote that is open here (/forum/votes) and subscribes to their own post
// (/activity). "refetch" first on the last three. Go back within 30 seconds of
// the answer: later the list asks the API again and proves nothing.

import { postOf } from "./web-shots-post-edit.mjs";

const SITE = "https://titan.tf";
const ID = "([0-9a-f]{24})";
const BALLOT = new RegExp(`^/api/workshop/votes/${ID}/ballots$`);
const FAVOURITE = new RegExp(`^/api/workshop/submissions/${ID}/favourite$`);
const ITEM_VOTE = new RegExp(`^/api/workshop/submissions/${ID}/vote$`);
const RSVP = new RegExp(`^/api/events/${ID}/rsvp$`);
const SUBSCRIPTION = /^\/api\/social\/posts\/0{20}1574\/subscription$/;
const EVENT_PAGE = new RegExp(`^/events/${ID}$`);

/** The live numbers of a workshop item, which the player's answer adds to. */
async function itemOf(id) {
	const answer = await fetch(`${SITE}/api/workshop/submissions/${id}?view=0`);
	return answer.json();
}

/** The results of a vote with one more ballot in them. */
function withBallot(results, optionIds) {
	const counted = results.map((option) => ({
		...option,
		count: option.count + (optionIds.includes(option.optionId) ? 1 : 0),
	}));
	const total = counted.reduce((sum, { count }) => sum + count, 0);
	return counted.map((option) => ({
		...option,
		percentage: Math.round((option.count / total) * 10_000) / 100,
	}));
}

/** The live vote, open for the player until they voted. */
const voteFor = (live, optionIds) => ({
	...live,
	me: {
		responded: optionIds !== undefined,
		reward: 0,
		ticketBalance: 0,
		ticketsUsed: 0,
		votedAt: optionIds ? new Date().toISOString() : null,
		votedFor: optionIds ?? [],
	},
	results: optionIds ? withBallot(live.results, optionIds) : live.results,
	stats: { ...live.stats, votes: live.stats.votes + (optionIds ? 1 : 0) },
	votingOpen: true,
});

/** An event page opened from a list: this event takes registrations. */
async function openEvents(context) {
	await context.route(
		({ hostname, pathname }) =>
			hostname === "titan.tf" && EVENT_PAGE.test(pathname),
		async (route) => {
			if (route.request().resourceType() === "document") {
				await route.fallback();
				return;
			}
			const response = await route.fetch();
			const body = await response.text();
			await route.fulfill({
				body: body.replaceAll('"canRegister":false', '"canRegister":true'),
				response,
			});
		}
	);
}

/** The set for one signed-in test player. */
export const backAnswers = (viewer) => () => {
	const ballots = new Map();
	const answers = new Map();
	const post = postOf(viewer, "TEST DATA: a post", null);
	const eventFor = (event) => ({
		...event,
		canRegister: true,
		myRsvp: answers.get(event.id) ?? null,
	});
	return {
		reads: {
			"/api/core/viewer": () => viewer,
			"/api/events": (live) => ({
				...live,
				live: live.live.map(eventFor),
				soon: live.soon.map(eventFor),
			}),
			"/api/social/feed": (live, query) =>
				query.has("after") || query.has("cursor")
					? { ...live, items: [] }
					: { ...live, items: [post], pinned: [], threads: [] },
			"/api/workshop/votes/*": (live, _query, path) =>
				live.vote ? voteFor(live, ballots.get(path.split("/")[4])) : live,
		},
		setUp: [openEvents],
		writes: [
			{
				answer: ([, id], { optionIds }) => {
					ballots.set(id, optionIds);
					return { payout: 0, ticket: false };
				},
				method: "POST",
				path: BALLOT,
			},
			{
				answer: async ([, id], { favourited }) => {
					const { favouriteCount } = await itemOf(id);
					return {
						favourited,
						favouriteCount: favouriteCount + (favourited ? 1 : 0),
					};
				},
				method: "PUT",
				path: FAVOURITE,
			},
			{
				answer: async ([, id], { value }) => {
					const { downvotes, upvotes } = await itemOf(id);
					const down = downvotes + (value === -1 ? 1 : 0);
					const up = upvotes + (value === 1 ? 1 : 0);
					return {
						downvotes: down,
						myVote: value,
						score: up - down,
						upvotes: up,
					};
				},
				method: "PUT",
				path: ITEM_VOTE,
			},
			{
				answer: ([, id], { response }) => {
					answers.set(id, response);
					return {
						counts: { maybe: 0, no: 0, yes: response === "yes" ? 1 : 0 },
						response,
					};
				},
				method: "PUT",
				path: RSVP,
			},
			{
				answer: (_match, { subscribed }) => {
					post.subscribed = subscribed;
					return { subscribed };
				},
				method: "PUT",
				path: SUBSCRIPTION,
			},
		],
	};
};
