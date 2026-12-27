// Test data of a big chest opening (#1721) for the Web shots workflow, the
// sets "bulk-running" (the progress toast, on any page), "bulk-done" (the
// finished toast; "See result" opens the window) and "bulk-auto" (chests that
// opened by themselves, #2281) of web-shots-fixtures.mjs.
// The player and the numbers are made up; the items have real art.
import { CHEST_PULLS } from "./web-shots-chest.mjs";

const JOB_SEEN = /^\/api\/bulk-jobs\/test-bulk-job\/seen$/;
const CHOSEN = 7000;
const IN_TRADES = 10;
/** How often each of the chest's items came, best first; 6,990 in all. */
const COUNTS = [210, 480, 960, 1340, 1800, 2200];
const RANK = ["Epic", "Rare", "Uncommon", "Common"];

const drops = [...CHEST_PULLS]
	.sort((a, b) => RANK.indexOf(a.quality) - RANK.indexOf(b.quality))
	.map((item, index) => ({
		bonus: false,
		count: COUNTS[index],
		item: {
			description: "",
			function: "",
			legacyId: null,
			levelRange: null,
			limited: false,
			price: 0,
			sale: 0,
			...item,
		},
		key: item.itemId,
		level: 100 - index,
		unusual: null,
	}));

const running = {
	auto: false,
	best: { ...drops[0], count: 1 },
	createdAt: "2026-12-25T12:00:00.000Z",
	done: 2400,
	failed: [],
	finishedAt: null,
	id: "test-bulk-job",
	kind: "chests",
	label: null,
	play: null,
	reel: false,
	retrying: false,
	seen: false,
	status: "running",
	stopping: false,
	total: CHOSEN,
};

const finished = {
	...running,
	done: CHOSEN - IN_TRADES,
	failed: [
		{
			code: "ITEM_LOCKED",
			count: IN_TRADES,
			message: "This item is in a trade.",
		},
	],
	finishedAt: "2026-12-25T12:04:00.000Z",
	play: {
		battlepassXp: 0,
		capped: false,
		dailyGems: 0,
		game: "chests",
		level: 42,
		levelUps: [41, 42],
		xp: 1500,
		xpCap: 1500,
	},
	status: "done",
};

/** A result nobody looked at, or an opening on its way. */
const bulkOpening =
	(viewer, job, items = drops) =>
	() => {
		let seen = false;
		return {
			reads: {
				"/api/bulk-jobs": () => ({ jobs: seen ? [] : [job] }),
				"/api/bulk-jobs/test-bulk-job": () => ({
					detail: null,
					job: { ...job, seen },
				}),
				"/api/bulk-jobs/test-bulk-job/drops": () => ({
					items,
					limit: 60,
					page: 1,
					pages: 1,
					total: drops.length,
				}),
				"/api/core/viewer": () => viewer,
			},
			writes: [
				{
					answer: () => {
						seen = true;
						return { ...job, seen };
					},
					method: "POST",
					path: JOB_SEEN,
				},
			],
		};
	};

const AUTO_COUNTS = [1, 1, 2, 2, 3, 3];
const byItself = {
	...finished,
	auto: true,
	done: 12,
	failed: [],
	play: null,
	total: 12,
};

/** A press on "open 7,000 chests", and twelve that opened by themselves. */
export const bulkSets = (viewer) => ({
	"bulk-auto": bulkOpening(
		viewer,
		byItself,
		drops.map((drop, index) => ({ ...drop, count: AUTO_COUNTS[index] }))
	),
	"bulk-done": bulkOpening(viewer, finished),
	"bulk-running": bulkOpening(viewer, running),
});
