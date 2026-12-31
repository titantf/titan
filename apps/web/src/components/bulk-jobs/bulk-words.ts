// The sentences of the bulk job toast and result window (#1721), in one place
// so they can be read and tested without a page.
import type { ArcadePlayReward } from "@hype/contracts/arcade-play";
import { bulkDropName } from "@hype/contracts/bulk-drop-name";
import {
	BULK_FAULT_CODE,
	type BulkJob,
	type BulkKind,
	bulkLeftCount,
} from "@hype/contracts/bulk-jobs";
import { formatNumber, formatNumberFull } from "@/lib/format";

interface KindWords {
	/** "Opening chests": while it runs. */
	doing: string;
	/** "opened": after it. */
	done: string;
	/** Under the result's title. */
	note: string;
	one: string;
	other: string;
}

const WORDS: Record<BulkKind, KindWords> = {
	cards: {
		doing: "Crafting card sets",
		done: "crafted",
		note: "The items from the supply crates are in your inventory.",
		one: "card set",
		other: "card sets",
	},
	chests: {
		doing: "Opening chests",
		done: "opened",
		note: "Everything is already in your inventory.",
		one: "chest",
		other: "chests",
	},
	collection: {
		doing: "Slotting items",
		done: "slotted",
		note: "They are in your collection book.",
		one: "item",
		other: "items",
	},
	contracts: {
		doing: "Claiming contracts",
		done: "claimed",
		note: "The rewards are already on your account.",
		one: "contract",
		other: "contracts",
	},
	eggs: {
		doing: "Hatching eggs",
		done: "hatched",
		note: "Every pet is already in your inventory.",
		one: "egg",
		other: "eggs",
	},
	feed: {
		doing: "Feeding pets",
		done: "fed",
		note: "Each pet had one meal.",
		one: "pet",
		other: "pets",
	},
	lottery: {
		doing: "Buying tickets",
		done: "bought",
		note: "Random tickets for the lottery.",
		one: "ticket",
		other: "tickets",
	},
	safe: {
		doing: "Trying codes",
		done: "tried",
		note: "Random tries on Break the Safe.",
		one: "code",
		other: "codes",
	},
	sell: {
		doing: "Putting pets up for sale",
		done: "put up for sale",
		note: "They are on the Market.",
		one: "pet",
		other: "pets",
	},
	takeout: {
		doing: "Taking items out",
		done: "taken out",
		note: "They are back in your backpack.",
		one: "item",
		other: "items",
	},
};

/** "1 chest", "7,000 chests". Exact, so a counter moves with every chest. */
const amount = (kind: BulkKind, n: number): string =>
	`${formatNumberFull(n)} ${n === 1 ? WORDS[kind].one : WORDS[kind].other}`;

const capital = (text: string): string =>
	`${text.charAt(0).toUpperCase()}${text.slice(1)}`;

export const kindNote = (job: Pick<BulkJob, "kind" | "label">): string =>
	job.label ? `${job.label}. ${WORDS[job.kind].note}` : WORDS[job.kind].note;

/**
 * "Opening chests, 2,400 of 7,000", then "Opened 6,990 of 7,000 chests"; one
 * that ran by itself (#2281) says "Opened 12 chests for you".
 */
export function bulkTitle(
	job: Pick<BulkJob, "done" | "kind" | "status" | "total"> &
		Partial<Pick<BulkJob, "auto">>
): string {
	const { doing, done } = WORDS[job.kind];
	if (job.status === "running") {
		return `${doing}, ${formatNumberFull(job.done)} of ${formatNumberFull(job.total)}`;
	}
	const what =
		job.done === job.total
			? amount(job.kind, job.done)
			: `${formatNumberFull(job.done)} of ${amount(job.kind, job.total)}`;
	return `${capital(done)} ${what}${job.auto ? " for you" : ""}`;
}

/** The toast's second line: trouble first, else the best item. */
export function bulkNote(job: BulkJob): string | null {
	const running = job.status === "running";
	if (running && job.stopping) {
		return "Stopping after this group.";
	}
	if (running && job.retrying) {
		return "The last group did not go through. Trying again.";
	}
	if (!job.best) {
		return null;
	}
	return `${running ? "Best so far" : "Best"}: ${bulkDropName(job.best)}`;
}

/** What the job did not get to, once it ended. */
function leftLines(job: BulkJob): string[] {
	const { done } = WORDS[job.kind];
	const left = bulkLeftCount(job);
	if (left <= 0 || job.status === "running") {
		return [];
	}
	const wereNot = `${amount(job.kind, left)} ${left === 1 ? "was" : "were"} not ${done}`;
	if (job.stopping) {
		return [`${wereNot} because you pressed Stop.`];
	}
	// It gave up: nothing went through any more, and the rest is still there.
	if (job.failed.some(({ code }) => code === BULK_FAULT_CODE)) {
		return [`${wereNot}. You can try again.`];
	}
	// The player turned the setting off, or a Golden Key waits (#2281).
	return job.auto
		? [
				`${wereNot}. ${left === 1 ? "It is" : "They are"} still in your inventory.`,
			]
		: [`${wereNot}: there was nothing left to work on.`];
}

/**
 * Why the rest did not go through, one line per reason. An Auto slot (#1772)
 * names each skipped copy with its reason instead.
 */
export function missedLines(job: BulkJob): string[] {
	const { done } = WORDS[job.kind];
	const failed = job.kind === "collection" ? [] : job.failed;
	return [
		...failed.map(
			({ count, message }) =>
				`${amount(job.kind, count)} could not be ${done}: ${message}`
		),
		...leftLines(job),
	];
}

/** The highest level a job took the player to: "You reached level 42." */
export function levelLine(
	play: Pick<ArcadePlayReward, "levelUps"> | null
): string | null {
	return play && play.levelUps.length > 0
		? `You reached level ${formatNumber(Math.max(...play.levelUps))}.`
		: null;
}

/** A press while a job of the same kind still runs starts nothing new. */
export const stillRunning = (kind: BulkKind): string =>
	`${WORDS[kind].doing} is still going on. Try again when it is done.`;
