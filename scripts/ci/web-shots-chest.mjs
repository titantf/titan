// Test data of opening chests for the Web shots workflow, the set "chest-open"
// of web-shots-fixtures.mjs: on /inventory/me?category=Chest press Open.
// "one-copy" and "stocking" open their own items with it.
import { CARD_ITEM, chestItem } from "./web-shots-item-card.mjs";

/** What the test chests give, best first. */
export const CHEST_PULLS = [
	{ ...chestItem("Name Tag: Arcade", "Common", "name-tag"), ...CARD_ITEM },
	chestItem("Encore Ticket", "Rare", "encore-ticket"),
	chestItem("Gift Wrap", "Uncommon", "gift-wrap"),
	chestItem("Deflator", "Rare", "deflator"),
	chestItem("Chat Megaphone", "Uncommon", "chat-megaphone"),
	chestItem("Giant Yourself", "Epic", "giant-yourself"),
];
const TEST_CHEST = {
	...chestItem("Test Chest", "Rare", "golden-key"),
	function: "Chest",
	image: "https://titan.tf/arcade/fortune/crate.webp",
	itemId: "test-chest",
	levelRange: null,
	type: "Chest",
};

const OPEN_CHESTS = /^\/api\/inventory\/chests\/jobs$/;
const JOB_SEEN = /^\/api\/bulk-jobs\/test-job\/seen$/;

/** A finished opening of `count` chests, small enough for the reel. */
const openingJob = (count) => ({
	auto: false,
	best: null,
	createdAt: "2026-12-20T12:00:00.000Z",
	done: count,
	failed: [],
	finishedAt: "2026-12-20T12:00:01.000Z",
	id: "test-job",
	kind: "chests",
	label: null,
	play: null,
	reel: true,
	retrying: false,
	seen: false,
	status: "done",
	stopping: false,
	total: count,
});

/** Opening chests (/inventory/me?category=Chest): one for each of `pulls`. */
export function chestOpen(pulls = CHEST_PULLS, chest = TEST_CHEST) {
	let left = pulls.map((_, index) => `test-chest-${index}`);
	return {
		reads: {
			"/api/bulk-jobs": () => ({ jobs: [] }),
			"/api/inventory/chests": () => ({
				items: left.map((id) => ({
					...chest,
					count: 1,
					favourite: false,
					id,
				})),
				kinds: left.length > 0 ? [{ ...chest, count: left.length }] : [],
				limit: 120,
				page: 1,
				pages: 1,
				total: left.length,
			}),
			[`/api/inventory/chests/contents/${chest.itemId}`]: () => ({
				chest,
				pools: [
					{
						chancePct: 100,
						items: pulls,
						kind: "base",
						total: pulls.length,
					},
				],
				paintedChancePct: 5,
				unusual: null,
			}),
			"/api/inventory/chests/test-chest-0/reel": () => ({
				items: Array.from({ length: 8 }, () => pulls).flat(),
				upgradeChancePct: 3,
			}),
		},
		writes: [
			{
				answer: (_match, { pick }) => {
					const opened = pick.ids ?? left.slice(0, pick.count);
					left = left.filter((id) => !opened.includes(id));
					return {
						job: openingJob(opened.length),
						results: opened.map((chestId, index) => {
							const pull = pulls[index % pulls.length];
							// The site reads the copy's own level off the item.
							const item = {
								...pull,
								level: pull.level ?? 87 - index * 9,
								unusual: pull.unusual ?? null,
							};
							return {
								chemistrySet: null,
								chestId,
								goldenKey: null,
								inventoryId: `test-copy-${chestId}`,
								item,
								level: item.level,
								unusual: item.unusual,
								upgraded: index === 0 && chest.function === "Chest",
							};
						}),
						started: true,
					};
				},
				method: "POST",
				path: OPEN_CHESTS,
			},
			{ answer: () => ({}), method: "POST", path: JOB_SEEN },
		],
	};
}
