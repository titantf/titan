// The reads behind the stored packs of the challenges hub (./hub.ts), started
// together for the ids of the last request (../../lib/read-ahead.ts). One after
// the other they were five waits: packs, steps, rewards, items (#3182).
// Everything here is the same for every player, and requests of the same moment
// share the rows: do not change them.
import {
	ChallengeModel,
	ChallengeRequirementModel,
	ChallengeSetModel,
	EventModel,
	LawModuleModel,
	type mongoose,
} from "@hype/db";

import { readAhead } from "../../lib/read-ahead";
import {
	OBJECTIVE_FIELDS,
	type WithObjectives,
} from "../game/challenges-contracts/challenge-objectives";
import { STEP_IN_PLAY } from "../game/challenges-contracts/game-fit";
import {
	challengeRewardRows,
	rewardItems,
	setRewardRows,
	userViews,
} from "./views";

type Id = mongoose.Types.ObjectId;

export interface ChallengeDoc extends WithObjectives {
	_id: Id;
	description?: string | null;
	/** Titan Law filter and the legacy columns it is read from (step rules). */
	filter?: unknown;
	lawModuleId?: Id | null;
	map?: string | null;
	name: string;
	/** Counts from this many hours after the player got the pack (#2089). */
	opensAfterHours?: number | null;
	parameters?: string | null;
	points: number;
	/** Its place in the pack. */
	position?: number | null;
	setId: Id;
	/** Absent or null on 189 challenges of the legacy import. */
	unlockAt?: Date | null;
}

export interface RequirementDoc {
	_id: Id;
	requiredSetId: Id;
	setId: Id;
}

export interface EventDoc {
	_id: Id;
	banner?: string | null;
	title: string;
}

const byId = (row: { _id: unknown }) => String(row._id);
const bySet = (row: { setId: unknown }) => String(row.setId);

const events = readAhead(
	(ids) =>
		EventModel.find({ _id: { $in: ids } }, { banner: 1, title: 1 }).lean<
			EventDoc[]
		>(),
	byId
);

const hosts = readAhead(
	async (ids) => [...(await userViews(ids)).values()],
	(host) => host.userId
);

const modules = readAhead(
	(ids) =>
		LawModuleModel.find(
			{ _id: { $in: ids } },
			{ code: 1, description: 1 }
		).lean(),
	byId
);

const requiredSets = readAhead(
	(ids) => ChallengeSetModel.find({ _id: { $in: ids } }, { name: 1 }).lean(),
	byId
);

const requiredSteps = readAhead(
	(ids) =>
		ChallengeModel.find(
			{ ...STEP_IN_PLAY, setId: { $in: ids } },
			{ setId: 1 }
		).lean(),
	bySet
);

const requirements = readAhead(
	(ids) =>
		ChallengeRequirementModel.find(
			{ setId: { $in: ids } },
			{ requiredSetId: 1, setId: 1 }
		).lean<RequirementDoc[]>(),
	bySet
);

const steps = readAhead(
	(ids) =>
		ChallengeModel.find(
			{ setId: { $in: ids } },
			{
				...OBJECTIVE_FIELDS,
				description: 1,
				filter: 1,
				lawModuleId: 1,
				map: 1,
				name: 1,
				opensAfterHours: 1,
				parameters: 1,
				points: 1,
				position: 1,
				setId: 1,
				unlockAt: 1,
			}
		).lean<ChallengeDoc[]>(),
	bySet
);

const setRewards = readAhead(setRewardRows, bySet);
const setItems = readAhead(rewardItems, byId);
const stepRewards = readAhead(challengeRewardRows, (row) =>
	String(row.challengeId)
);
const stepItems = readAhead(rewardItems, byId);

/** Starts every read; each gives its rows once their ids are known. */
export const startPackReads = () => ({
	events: events(),
	hosts: hosts(),
	modules: modules(),
	requiredSets: requiredSets(),
	requiredSteps: requiredSteps(),
	requirements: requirements(),
	setRewards: { items: setItems(), rows: setRewards() },
	stepRewards: { items: stepItems(), rows: stepRewards() },
	steps: steps(),
});

export type PackReads = ReturnType<typeof startPackReads>;
