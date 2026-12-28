// `!dailies` (titantf/titan#1954): titan.tf/dailies as a menu. The website pays
// most tasks as soon as they are done; what has a Claim button there and does
// not need a visit (Steam group, weekly playtime) is collected here.
import { formatLeft } from "@hype/contracts/guilds-week";
import { utcWeekResetsAt } from "@hype/contracts/utc-day";
import { ProfileModel } from "@hype/db";
import { WEEKLY_REWARD_TIERS } from "@hype/game-contract";

import { badRequest, notFound, tooManyRequests } from "../../../lib/http";
import { hitMongo } from "../../../lib/rate-limit";
import {
	claimDailyTask,
	DAILY_TASK_DEFS,
	type DailyProfileLike,
	type DailyTask,
	type DailyTaskStatus,
	dailyStatus,
	STREAK_MAX_DAY,
} from "../../progression/dailies";
import { STREAK_CHEST } from "../../progression/streak-chest";
import { secondsSince, weeklyClaims } from "../players-chat/playtime";
import { hoursOf } from "../players-chat/util";
import {
	claimWeeklyOnSite,
	type WeeklyTier,
} from "../players-chat/weekly-claim";
import type { MenuPlayer, MenuRow, MenuScreen, PlayerMenu } from "./types";

const TITLE = "Daily tasks";
const SITE = "/dailies";
/** Pages. */
const WEEK = "week";
const TASK = "t:";
const TIER = "w:";
/** Actions. */
const COLLECT_GROUP = "collect:steamGroup";
const COLLECT_TIER = "collect:";

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

/** Short enough for "<name>: again in 23 h" in one row. */
const NAMES: Record<DailyTask, string> = {
	arcade: "Arcade",
	comment: "Comment",
	forumComment: "Forum comment",
	forumReact: "Forum reaction",
	forumThread: "Forum thread",
	like: "Like",
	post: "Post",
	steamGroup: "Steam group",
	visit: "Website visit",
};

/** Where a task is done (`href` of its definition). */
const PLACES: Partial<Record<string, string>> = {
	"/activity": "Open the activity feed",
	"/arcade": "Open the arcade",
	"/forum": "Open the forum",
};

interface TierStatus {
	claimable: boolean;
	claimed: boolean;
	tier: WeeklyTier;
}

interface State {
	now: Date;
	/** In-game seconds of the last 7 days. */
	seconds: number;
	/** The day of the posting streak the next post pays; 0 before the first one. */
	streak: number;
	tasks: DailyTaskStatus[];
	tiers: TierStatus[];
}

const gemsText = (gems: number) => `${gems} ${gems === 1 ? "gem" : "gems"}`;

/** "42 min", "6 h", "3 d 4 h": rounded up, so it is never open later than it says. */
function leftText(until: Date, now: Date): string {
	const ms = until.getTime() - now.getTime();
	const unit = ms > HOUR_MS ? HOUR_MS : MINUTE_MS;
	return formatLeft(Math.ceil(ms / unit) * unit);
}

async function loadState({ steamId, userId }: MenuPlayer): Promise<State> {
	const now = new Date();
	const [profile, seconds] = await Promise.all([
		ProfileModel.findOne(
			{ userId },
			{ activityStreak: 1, daily: 1, plusUntil: 1, weekly: 1 }
		).lean<DailyProfileLike & { weekly?: Record<string, unknown> | null }>(),
		secondsSince(steamId, now, 7),
	]);
	if (!profile) {
		throw notFound("Profile not found");
	}
	const claims = weeklyClaims(profile.weekly, now);
	return {
		now,
		seconds,
		streak: profile.activityStreak ?? 0,
		tasks: dailyStatus(profile, now),
		tiers: WEEKLY_REWARD_TIERS.map((tier) => ({
			claimable: !claims[tier.key] && seconds >= tier.hours * 3600,
			claimed: claims[tier.key],
			tier,
		})),
	};
}

/* ---------------------------------- rows ---------------------------------- */

const groupRow = ({ gems }: DailyTaskStatus): MenuRow => ({
	confirm: `You get ${gemsText(gems)} if you are in our Steam group.\n\nOnce a day.`,
	id: COLLECT_GROUP,
	kind: "act",
	text: `Collect ${gemsText(gems)}: ${NAMES.steamGroup}`,
	yes: "Collect",
});

const collectTierRow = ({ tier }: TierStatus): MenuRow => ({
	confirm: `You get: ${tier.label}\n\nFor ${tier.hours} hours of play. Once a week.`,
	id: `${COLLECT_TIER}${tier.key}`,
	kind: "act",
	text: `Collect: ${tier.hours} hours of play`,
	yes: "Collect",
});

/** What an open task pays, in one row. */
function payText({ gems, key }: DailyTaskStatus, streak: number): string {
	if (key !== "post") {
		return gemsText(gems);
	}
	if (streak === 0) {
		return "starts your streak";
	}
	return streak === STREAK_MAX_DAY
		? `${gemsText(gems)} + ${STREAK_CHEST.name}`
		: gemsText(gems);
}

function taskRow(task: DailyTaskStatus, { now, streak }: State): MenuRow {
	if (task.key === "steamGroup" && task.available) {
		return groupRow(task);
	}
	const state = task.resetsAt
		? `again in ${leftText(new Date(task.resetsAt), now)}`
		: payText(task, streak);
	return {
		id: `${TASK}${task.key}`,
		kind: "page",
		text: `${NAMES[task.key]}: ${state}`,
	};
}

function tierRow(status: TierStatus, seconds: number): MenuRow {
	if (status.claimable) {
		return collectTierRow(status);
	}
	const { hours, key } = status.tier;
	return {
		id: `${TIER}${key}`,
		kind: "page",
		text: status.claimed
			? `${hours} hours: collected`
			: `${hours} hours: ${hoursOf(seconds)} h so far`,
	};
}

/* ---------------------------------- pages --------------------------------- */

function firstPage(state: State): MenuScreen {
	const open = state.tasks.filter((task) => task.available);
	const done = state.tasks.filter((task) => !task.available);
	const gems = open.reduce((sum, task) => sum + task.gems, 0);
	const row = (task: DailyTaskStatus) => taskRow(task, state);
	return {
		rows: [
			...state.tiers.filter((tier) => tier.claimable).map(collectTierRow),
			// What can be collected right here comes before what is still to do.
			...open.filter(({ key }) => key === "steamGroup").map(row),
			...open.filter(({ key }) => key !== "steamGroup").map(row),
			{
				id: WEEK,
				kind: "page",
				text: `Weekly playtime: ${hoursOf(state.seconds)} h`,
			},
			...done.map(row),
		],
		site: SITE,
		text: [
			open.length === 0
				? "All tasks are done."
				: `${done.length} of ${state.tasks.length} done, ${gemsText(gems)} left to get.`,
			"Most tasks open again 24 hours after you did them.",
		],
		title: TITLE,
	};
}

/** The posting streak: day N pays N times 10 gems. */
function streakText({ gems }: DailyTaskStatus, streak: number): string {
	if (streak === 0) {
		return "Your first post starts the streak. The one after it pays gems.";
	}
	const pays = `Day ${streak} of ${STREAK_MAX_DAY} pays ${gemsText(gems)}`;
	return streak === STREAK_MAX_DAY
		? `${pays} and an ${STREAK_CHEST.name}.`
		: `${pays}. Day ${STREAK_MAX_DAY} also gives an ${STREAK_CHEST.name}.`;
}

function taskStateText({ key, resetsAt }: DailyTaskStatus, now: Date): string {
	if (resetsAt) {
		return `Done. Opens again in ${leftText(new Date(resetsAt), now)}.`;
	}
	if (key === "visit") {
		return "Open your daily tasks on the website and press Claim.";
	}
	// Its hint and its Collect row say it all.
	if (key === "steamGroup") {
		return "";
	}
	return "The reward is added as soon as you do it.";
}

function taskPage(task: DailyTaskStatus, state: State): MenuScreen {
	const { hint, href } = DAILY_TASK_DEFS[task.key];
	const place = PLACES[href];
	const rows: MenuRow[] = [];
	if (task.available && task.key === "steamGroup") {
		rows.push(groupRow(task));
	} else if (task.available && place) {
		rows.push({ id: href, kind: "site", text: place });
	}
	return {
		rows,
		site: SITE,
		text: [
			`${hint}.`,
			task.key === "post" ? streakText(task, state.streak) : "",
			taskStateText(task, state.now),
		],
		title: `${TITLE} -> ${NAMES[task.key]}`,
	};
}

const weekLeft = (now: Date) => leftText(utcWeekResetsAt(now), now);

function weekPage({ now, seconds, tiers }: State): MenuScreen {
	return {
		rows: tiers.map((status) => tierRow(status, seconds)),
		site: SITE,
		text: [
			`You played ${hoursOf(seconds)} hours in the last 7 days.`,
			`Rewards you reach in game are added at once. All of them open again in ${weekLeft(now)}.`,
		],
		title: `${TITLE} -> Weekly playtime`,
	};
}

function tierPage(status: TierStatus, { now, seconds }: State): MenuScreen {
	const { hours, label } = status.tier;
	return {
		rows: status.claimable ? [collectTierRow(status)] : [],
		site: SITE,
		text: [
			`Play ${hours} hours in 7 days to get: ${label}.`,
			status.claimed
				? `Collected. Opens again in ${weekLeft(now)}.`
				: `You played ${hoursOf(seconds)} of ${hours} hours.`,
		],
		title: `${TITLE} -> ${hours} hours`,
	};
}

/* --------------------------------- collect -------------------------------- */

/** The website's own limit (routes/progression/dailies.ts), on the same count. */
async function limit(key: string, max: number, userId: string): Promise<void> {
	const { count } = await hitMongo(`${key}:u:${userId}`, MINUTE_MS);
	if (count > max) {
		throw tooManyRequests("Too many tries. Wait a minute, then try again.");
	}
}

async function collect(userId: string, action: string): Promise<string> {
	if (action === COLLECT_GROUP) {
		await limit("progression.daily", 20, userId);
		const { gems } = await claimDailyTask(userId, "steamGroup");
		return `You got ${gemsText(gems)} for being in our Steam group.`;
	}
	const tier = WEEKLY_REWARD_TIERS.find(
		({ key }) => action === `${COLLECT_TIER}${key}`
	);
	if (!tier) {
		throw badRequest("This reward can not be collected in game.");
	}
	await limit("progression.weekly", 10, userId);
	const { label } = await claimWeeklyOnSite(userId, tier.key);
	return `You got: ${label}. It is in your inventory.`;
}

export const dailiesMenu: PlayerMenu = {
	act: async ({ actor }, { action, page }) => ({
		message: await collect(actor.id, action),
		// Never a page that could fail after the reward was paid.
		page: page === WEEK ? WEEK : "",
	}),
	screen: async (player, page) => {
		const state = await loadState(player);
		if (page === "") {
			return firstPage(state);
		}
		if (page === WEEK) {
			return weekPage(state);
		}
		const task = state.tasks.find(({ key }) => page === `${TASK}${key}`);
		if (task) {
			return taskPage(task, state);
		}
		const status = state.tiers.find(
			({ tier }) => page === `${TIER}${tier.key}`
		);
		if (!status) {
			throw notFound();
		}
		return tierPage(status, state);
	},
};
