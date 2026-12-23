// What the Handler can talk about on each contracts page (#1602), from the
// data that page shows. Pure, so the words can be tested; the order is what
// he says first. His lines are in merchant-handler.json.

import type { Hub } from "@hype/contracts/challenges";
import { plainText } from "@hype/contracts/colour-codes";
import type { ContractsHub, HubContract } from "@hype/contracts/contracts-hub";
import {
	type RunningTeamContracts,
	TEAM_CONTRACT_NAMES,
} from "@hype/contracts/team-contracts";

import {
	type Campaign,
	campaignOf,
} from "@/components/challenges/campaign/campaign-model";
import { setsIn } from "@/components/challenges/hub-search";
import { openCount, readyIds } from "@/components/contracts-hub/hub-model";
import { scopeHub } from "@/components/contracts-hub/hub-tabs";
import { rewardsLine } from "@/components/contracts-hub/hub-words";
import { countLabel, formatNumber } from "@/lib/format";

import type { CommunityFact, MineFact, WorkshopFact } from "./handler-facts";
import {
	credits,
	DAY,
	type MerchantNews,
	until,
	untilLabel,
} from "./merchant-events";

type HandlerNews = MerchantNews<"handler">;

const BOARD_KINDS: ReadonlySet<HubContract["kind"]> = new Set([
	"job",
	"side",
	"class",
]);

const nameOf = (contract: HubContract) =>
	plainText(contract.name) || plainText(contract.description);

function newContractNews(
	hub: ContractsHub,
	seen: ReadonlySet<string>
): HandlerNews | null {
	const offered = hub.contracts.filter(
		(contract) =>
			contract.status === "offered" &&
			BOARD_KINDS.has(contract.kind) &&
			nameOf(contract) !== "" &&
			!seen.has(contract.id)
	);
	// Jobs first: they are what the board is for.
	const fresh =
		offered.find((contract) => contract.kind === "job") ?? offered[0];
	if (!fresh) {
		return null;
	}
	return {
		event: "newContract",
		key: `new:${fresh.id}`,
		seen: fresh.id,
		values: {
			name: nameOf(fresh),
			reward: rewardsLine(fresh.rewards) || "nothing but glory",
		},
	};
}

function heldNews(hub: ContractsHub, nowMs: number): HandlerNews[] {
	const news: HandlerNews[] = [];
	const done = hub.contracts.filter((c) => c.status === "complete");
	const [first] = done;
	if (first) {
		news.push({
			event: "claimReady",
			key: `claim:${done.map((c) => c.id).join(",")}`,
			values: { count: formatNumber(done.length), name: nameOf(first) },
		});
	}
	const late = hub.contracts.find(
		(c) => c.status === "overdue" && c.lateFeeCents > 0
	);
	if (late) {
		news.push({
			event: "overdue",
			key: `overdue:${late.id}`,
			values: { fee: credits(late.lateFeeCents), name: nameOf(late) },
		});
	}
	const soon = dueSoon(hub.contracts, nowMs);
	if (soon) {
		news.push({
			event: "deadline",
			key: `deadline:${soon.contract.id}`,
			values: {
				name: nameOf(soon.contract),
				time: untilLabel(soon.dueAt - nowMs),
			},
		});
	}
	return news;
}

/** The running contract whose deadline comes first, within a day. */
function dueSoon(contracts: readonly HubContract[], nowMs: number) {
	let soon: { contract: HubContract; dueAt: number } | null = null;
	for (const contract of contracts) {
		const dueAt =
			contract.status === "active" && contract.deadline
				? Date.parse(contract.deadline)
				: Number.NaN;
		const inDay = dueAt > nowMs && dueAt - nowMs < DAY;
		if (inDay && (soon === null || dueAt < soon.dueAt)) {
			soon = { contract, dueAt };
		}
	}
	return soon;
}

const SIGNED_OUT: HandlerNews = {
	event: "signedOut",
	key: "signed-out",
	values: {},
};

/**
 * The Contract market: finished work to claim, a late or nearly late
 * contract, a job the viewer has not heard about (`seen`), the restock.
 * Visitors hear about the board and that a contract needs a name.
 */
export function contractsNews(
	all: ContractsHub,
	seen: ReadonlySet<string>
): HandlerNews[] {
	const hub = scopeHub(all, "bounties");
	const nowMs = Date.parse(hub.now);
	const news = hub.viewer ? heldNews(hub, nowMs) : [];
	const fresh = newContractNews(hub, seen);
	if (fresh) {
		news.push(fresh);
	}
	if (!hub.viewer) {
		news.push(SIGNED_OUT);
	}
	const open = hub.contracts.some(
		(c) => c.status === "offered" || c.status === "active"
	);
	if (!open) {
		news.push({ event: "emptyBoard", key: "empty", values: {} });
	}
	news.push({
		event: "restock",
		key: `restock:${hub.jobs.nextRestockAt}`,
		values: { time: until(hub.jobs.nextRestockAt, nowMs) },
	});
	return news;
}

/** When the next daily contract drops, or that playing brings it. */
function nextDaily(hub: ContractsHub, nowMs: number): HandlerNews {
	const { nextDropAt } = hub.quests;
	return nextDropAt && Date.parse(nextDropAt) > nowMs
		? {
				event: "dailyNext",
				key: `daily-next:${nextDropAt}`,
				values: { time: until(nextDropAt, nowMs) },
			}
		: { event: "dailyPlay", key: "daily-play", values: {} };
}

/**
 * Daily: what waits to be claimed, the dailies the viewer holds, the next
 * drop. By number: a daily contract has no name, its task is its title.
 */
export function dailyNews(all: ContractsHub): HandlerNews[] {
	if (!all.viewer) {
		return [SIGNED_OUT];
	}
	const hub = scopeHub(all, "daily");
	const nowMs = Date.parse(hub.now);
	const news: HandlerNews[] = [];
	const ready = readyIds(hub.contracts, nowMs);
	if (ready.length > 0) {
		news.push({
			event: "dailyReady",
			key: `daily-ready:${ready.join(",")}`,
			values: { count: formatNumber(ready.length) },
		});
	}
	const held = openCount(hub.contracts, "quest", nowMs);
	const values = { count: formatNumber(held) };
	if (held >= hub.quests.max) {
		news.push({ event: "dailyFull", key: `daily-full:${held}`, values });
		return news;
	}
	if (held > 0) {
		news.push({ event: "dailies", key: `dailies:${held}`, values });
	}
	news.push(nextDaily(hub, nowMs));
	return news;
}

/** A campaign that ends this soon is worth a word. */
const CAMPAIGN_ENDS_MS = 7 * DAY;

const doneShare = (campaign: Campaign) => campaign.done / campaign.steps.length;

/**
 * Campaign: the open one the viewer is furthest in, and when it ends. `null`
 * is a visitor: the page itself asks for a sign-in.
 */
export function campaignNews(hub: Hub | null): HandlerNews[] {
	if (!hub) {
		return [SIGNED_OUT];
	}
	const nowMs = Date.parse(hub.now);
	const [first] = hub.categories
		.flatMap((from) =>
			setsIn(from, "live").map((open) => campaignOf(from, open, "live"))
		)
		.filter((c) => !c.locked && c.done < c.steps.length)
		.sort((a, b) => doneShare(b) - doneShare(a));
	if (!first) {
		return [{ event: "campaignNone", key: "campaign-none", values: {} }];
	}
	const { category, done, set, steps } = first;
	const name = plainText(set.name) || plainText(category.name);
	const news: HandlerNews[] = [
		done > 0
			? {
					event: "campaignSet",
					key: `campaign:${set.id}:${done}`,
					values: {
						done: formatNumber(done),
						name,
						total: formatNumber(steps.length),
					},
				}
			: { event: "campaignNew", key: `campaign:${set.id}`, values: { name } },
	];
	const left = set.expiresAt ? Date.parse(set.expiresAt) - nowMs : Number.NaN;
	if (left > 0 && left < CAMPAIGN_ENDS_MS) {
		news.push({
			event: "campaignEnds",
			key: `campaign-ends:${set.id}`,
			values: { name, time: untilLabel(left) },
		});
	}
	return news;
}

/** Community: this week's goal and how far everyone is, then the viewer's part. */
export function communityNews(
	{ current, points }: CommunityFact,
	nowMs: number
): HandlerNews[] {
	if (!current) {
		return [{ event: "communityNone", key: "community-none", values: {} }];
	}
	const { name } = current;
	const news: HandlerNews[] = [
		current.done
			? {
					event: "communityDone",
					key: `community-done:${current.week}`,
					values: { name },
				}
			: {
					event: "communityGoal",
					key: `community:${current.week}`,
					values: {
						goal: formatNumber(current.goal),
						name,
						progress: formatNumber(current.progress),
						time: until(current.endsAt, nowMs),
					},
				},
	];
	if (points > 0) {
		news.push({
			event: "communityShare",
			key: `community-share:${points}`,
			values: { points: countLabel(points, "point") },
		});
	}
	return news;
}

/** Team: the running Team Contract with the most time left to join. */
export function teamNews(running: RunningTeamContracts): HandlerNews[] {
	const nowMs = Date.parse(running.now);
	const [first] = running.contracts
		.filter((contract) => Date.parse(contract.endsAt) > nowMs)
		.sort((a, b) => Date.parse(b.endsAt) - Date.parse(a.endsAt));
	if (!first) {
		return [{ event: "teamNone", key: "team-none", values: {} }];
	}
	return [
		{
			event: "teamRunning",
			key: `team:${first.kind}:${first.server}:${first.startedAt}`,
			values: {
				name: TEAM_CONTRACT_NAMES[first.kind],
				server: plainText(first.server),
				time: until(first.endsAt, nowMs),
			},
		},
	];
}

/** Workshop contracts: the first one on the board, how many there are. */
export function workshopNews({ job, total }: WorkshopFact): HandlerNews[] {
	const news: HandlerNews[] = [];
	if (job) {
		news.push({
			event: "workshopJob",
			key: `workshop:${job.id}`,
			values: { name: job.name, reward: job.reward },
		});
	}
	if (total === 0) {
		news.push({ event: "workshopEmpty", key: "workshop-empty", values: {} });
	} else if (total !== null) {
		news.push({
			event: "workshopCount",
			key: `workshop-count:${total}`,
			values: { count: formatNumber(total) },
		});
	}
	news.push({ event: "workshopPost", key: "workshop-post", values: {} });
	return news;
}

/** My contracts: how many of the viewer's own are live. */
export function mineNews({ live }: MineFact): HandlerNews[] {
	return live > 0
		? [
				{
					event: "mineLive",
					key: `mine:${live}`,
					values: { count: formatNumber(live) },
				},
			]
		: [{ event: "mineNone", key: "mine-none", values: {} }];
}
