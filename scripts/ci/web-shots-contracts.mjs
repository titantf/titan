// Test data of the contracts pages for the Web shots workflow, sets of
// web-shots-fixtures.mjs over the live contracts, for a made-up player. The
// pages are made on the server, so "refetch" comes first.
//   contracts-empty   nothing on offer on the Market, three contracts already
//                     claimed (#1667)
//   contracts-locked  locked contracts on Elite and Campaign (#4896): one
//                     requirement, a checklist, a campaign that waits for
//                     another one and one to unlock with gems
//   contracts-unlock  the same, and open again from the second "refetch" on:
//                     the lock springs open
// The sets of the shared progress bar are in web-shots-steppers.mjs.
import { stepperSets } from "./web-shots-steppers.mjs";

const CLAIMED = 3;
const HOUR_MS = 3_600_000;

const ago = (hours) => new Date(Date.now() - hours * HOUR_MS).toISOString();

/** Nothing on the Market, for a made-up player. */
const contractsEmpty = (viewer) => () => ({
	reads: {
		"/api/core/viewer": () => viewer,
		"/api/progression/hub": (live) => {
			const jobs = live.contracts.filter(({ kind }) => kind === "job");
			const claimed = jobs.slice(0, CLAIMED).map((contract, i) => ({
				...contract,
				claimedAt: ago(5 + 20 * i),
				completedAt: ago(6 + 20 * i),
				dropFeeCents: null,
				offerEndsAt: null,
				startedAt: ago(12 + 20 * i),
				status: "claimed",
				tasks: contract.tasks.map((task) => ({ ...task, progress: task.goal })),
			}));
			return {
				...live,
				contracts: [
					...live.contracts.filter(({ kind }) => kind !== "job"),
					...claimed,
				],
				viewer: {
					credits: viewer.balances.credits,
					name: viewer.user.name,
					userId: viewer.user.id,
				},
			};
		},
	},
	writes: [],
});

const NEEDS = [
	[{ by: "grand", have: 0, need: 1 }],
	[
		{ by: "level", have: 80, need: 80 },
		{ by: "grand", have: 2, need: 3 },
	],
];

/** The first two class contracts wait for something, the others do not. */
function lockedClass(contracts) {
	const ids = contracts
		.filter(({ kind }) => kind === "class")
		.slice(0, NEEDS.length)
		.map(({ id }) => id);
	return contracts.map((contract) => {
		const lockNeeds = NEEDS[ids.indexOf(contract.id)];
		return lockNeeds
			? {
					...contract,
					lockedReason: "Not open yet.",
					lockNeeds,
					startedAt: null,
					status: "locked",
				}
			: contract;
	});
}

const openClass = (contracts) =>
	contracts.map((contract) =>
		contract.kind === "class"
			? { ...contract, lockedReason: null, lockNeeds: [], status: "offered" }
			: contract
	);

/** Of the live campaigns, the second waits for the first, the third for gems. */
function lockedCampaigns(categories) {
	const [first, second, third] = categories
		.flatMap(({ sets }) => sets)
		.filter(({ event, expired }) => !(event || expired));
	const change = {
		[second?.id]: { gemPrice: null, lockedBy: [first?.name] },
		[third?.id]: { gemPrice: 500, lockedBy: [] },
	};
	return categories.map((category) => ({
		...category,
		sets: category.sets.map((set) => ({ ...set, ...change[set.id] })),
	}));
}

const contractsLocked = (viewer, opens) => () => {
	const reads = { campaigns: 0, contracts: 0 };
	const isOpen = (page) => {
		reads[page] += 1;
		return opens && reads[page] > 1;
	};
	return {
		reads: {
			"/api/challenges/hub": (live) =>
				isOpen("campaigns")
					? live
					: { ...live, categories: lockedCampaigns(live.categories) },
			"/api/core/viewer": () => viewer,
			"/api/progression/hub": (live) => ({
				...live,
				contracts: isOpen("contracts")
					? openClass(live.contracts)
					: lockedClass(live.contracts),
				viewer: {
					credits: viewer.balances.credits,
					name: viewer.user.name,
					userId: viewer.user.id,
				},
			}),
		},
		writes: [],
	};
};

/** The sets for a made-up player. */
export const contractSets = (viewer) => ({
	"contracts-empty": contractsEmpty(viewer),
	"contracts-locked": contractsLocked(viewer, false),
	"contracts-unlock": contractsLocked(viewer, true),
	...stepperSets(viewer),
});
