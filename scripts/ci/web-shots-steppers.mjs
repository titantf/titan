// Test data of the shared timeline (#5177, #7003) for the Web shots workflow,
// sets of web-shots-contracts.mjs over the live contracts and campaigns.
//   steps-none   three contracts just taken, two class contracts locked and
//                nothing done for them, campaigns with no step done
//   steps-part   the same, each partly done
//   steps-done   all of it done: contracts to claim, no class contract locked
//                and every campaign finished
//   withdraw-none, withdraw-part, withdraw-done
//                what a withdrawal needs, on /bank/withdraw
// A mission's page has none, two or all four of its chests in the steps sets,
// and web-shots-stages.mjs adds the battle pass, community goals and dailies.
import { bank } from "./web-shots-bank.mjs";
import { stages } from "./web-shots-stages.mjs";

const HOUR_MS = 3_600_000;
const ago = (hours) => new Date(Date.now() - hours * HOUR_MS).toISOString();

/** How far the first, second, third... task or step is. */
const SHARES = { done: [], none: [], part: [1, 0.6, 0.3] };
const shareAt = (state, i) => (state === "done" ? 1 : (SHARES[state][i] ?? 0));

/** What the first class contracts wait for: a list, and one small count. */
const NEEDS = {
	done: [],
	none: [
		[
			{ by: "level", have: 0, need: 60 },
			{ by: "grand", have: 0, need: 3 },
		],
		[{ by: "job", have: 0, need: 10 }],
		[{ by: "level", have: 0, need: 60 }],
	],
	part: [
		[
			{ by: "level", have: 60, need: 60 },
			{ by: "grand", have: 2, need: 3 },
		],
		[{ by: "job", have: 3, need: 10 }],
		[{ by: "level", have: 42, need: 60 }],
	],
};

/** Three contracts of the Market: several tasks, a small and a large count. */
function heldJobs(jobs, state) {
	const several = jobs.find(({ tasks }) => tasks.length > 2);
	const [small, large] = jobs.filter(({ tasks }) => tasks.length === 1);
	const one = (job, label, goal) => ({
		...job,
		tasks: [{ ...job.tasks[0], goal, label }],
	});
	const held = [
		several,
		small && one(small, "Capture 10 control points", 10),
		large && one(large, "Deal 1,500,000 damage", 1_500_000),
	].filter(Boolean);
	return held.map((job) => ({
		...job,
		completedAt: state === "done" ? ago(1) : null,
		deadline: ago(-60),
		offerEndsAt: null,
		startedAt: ago(12),
		status: state === "done" ? "complete" : "active",
		tasks: job.tasks.map((task, i) => ({
			...task,
			progress: Math.floor(
				task.goal *
					(job.tasks.length === 1 && state === "part" ? 0.3 : shareAt(state, i))
			),
		})),
	}));
}

function contractsIn(contracts, state) {
	const held = heldJobs(
		contracts.filter(({ kind }) => kind === "job"),
		state
	);
	const ids = new Set(held.map(({ id }) => id));
	const waiting = contracts
		.filter(({ kind }) => kind === "class")
		.map(({ id }) => id);
	return [
		...held,
		...contracts
			.filter(({ id }) => !ids.has(id))
			.map((contract) => {
				const lockNeeds = NEEDS[state][waiting.indexOf(contract.id)];
				return lockNeeds
					? {
							...contract,
							lockedReason: "Not open yet.",
							lockNeeds,
							startedAt: null,
							status: "locked",
						}
					: contract;
			}),
	];
}

const stepIn = (challenge, state, i) => {
	const share = shareAt(state, i);
	const points = challenge.points ?? 0;
	return {
		...challenge,
		locked: share > 0 ? false : challenge.locked,
		progress: Math.floor(points * share),
		status: share === 1 ? "completed" : challenge.status,
	};
};

/** Every campaign as far as `state`; the second waits for the first. */
function campaignsIn(categories, state) {
	const [first, second] = categories
		.flatMap(({ sets }) => sets)
		.filter(({ event, expired }) => !(event || expired));
	return categories.map((category) => ({
		...category,
		sets: category.sets.map((set) => ({
			...set,
			challenges: set.challenges.map((c, i) => stepIn(c, state, i)),
			...(state !== "done" && first && set.id === second?.id
				? { gemPrice: null, lockedBy: [first.name] }
				: {}),
		})),
	}));
}

/** The star counts whose chest the player has. */
const PAID = { done: [2, 3, 4, 5], none: [], part: [2, 3] };
/** The missions that are in the pictures. */
const MISSIONS = ["mvm_ma_ep13_3_v3_nor_default"];

const steps = (viewer, state) => () => ({
	pages: stages(state).pages,
	reads: {
		...stages(state).reads,
		"/api/challenges/hub": (live) => ({
			...live,
			categories: campaignsIn(live.categories, state),
		}),
		"/api/core/viewer": () => viewer,
		"/api/progression/hub": (live) => ({
			...live,
			contracts: contractsIn(live.contracts, state),
			viewer: {
				credits: viewer.balances.credits,
				name: viewer.user.name,
				userId: viewer.user.id,
			},
		}),
		"/api/stats/leaderboards/missions/mine": () => ({
			items: MISSIONS.map((id) => {
				const paid = PAID[state];
				return { id, paid, stars: { best: paid.at(-1) ?? 0 } };
			}),
		}),
	},
	writes: [],
});

/** What a withdrawal needs: the key, what they have of it and the need. */
const WITHDRAWAL = [
	["steam", null, null],
	["level", 30, 30],
	["playtime", 10, 10],
	["accountAge", 30, 30],
	["titanBan", null, null],
	["tradeBan", null, null],
];

const requirementIn = (state, [key, full, need], i) => {
	const share = need === null && state === "part" ? 1 : shareAt(state, i % 3);
	return {
		have: full === null ? null : Math.floor(full * share),
		key,
		need,
		state: share === 1 ? "met" : "missing",
	};
};

const withdraw = (viewer, state) => () => {
	const set = bank(viewer)();
	return {
		...set,
		reads: {
			...set.reads,
			"/api/commerce/exchange/requirements": () => ({
				allowed: state === "done",
				requirements: WITHDRAWAL.map((row, i) => requirementIn(state, row, i)),
			}),
		},
	};
};

/** The sets for a made-up player. */
export const stepperSets = (viewer) => ({
	"steps-done": steps(viewer, "done"),
	"steps-none": steps(viewer, "none"),
	"steps-part": steps(viewer, "part"),
	"withdraw-done": withdraw(viewer, "done"),
	"withdraw-none": withdraw(viewer, "none"),
	"withdraw-part": withdraw(viewer, "part"),
});
