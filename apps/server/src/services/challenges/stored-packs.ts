// The packs of the challenges hub (./hub.ts) as they are stored: the enabled
// categories, their live packs and the steps, rules, hosts and events of those.
// The same for every player.
import {
	ChallengeCategoryModel,
	ChallengeModel,
	ChallengeRequirementModel,
	ChallengeSetModel,
	EventModel,
	type mongoose,
} from "@hype/db";

import {
	OBJECTIVE_FIELDS,
	type WithObjectives,
} from "../game/challenges-contracts/challenge-objectives";
import { shownNow } from "./season-preview";
import { userViews } from "./views";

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

export interface SetDoc {
	_id: Id;
	authorId?: Id | null;
	categoryId: Id;
	code: string;
	description?: string | null;
	enabled: boolean;
	/** The event it is the campaign of (#1495). */
	eventId?: Id | null;
	expiresAt?: Date | null;
	/** Unlocked with gems until then (#190). */
	freeAt?: Date | null;
	gemPrice?: number | null;
	image?: string | null;
	name: string;
	newPlayersOnly?: boolean | null;
	plusMonths?: number | null;
	rewardRequirement: number;
	/** The host who gives their own items as the rewards (#1496). */
	rewardsFrom?: Id | null;
	seasonKey?: string | null;
	unlockAt?: Date | null;
}

export async function storedPacks(now: Date) {
	const categories = await ChallengeCategoryModel.find({ enabled: true })
		.sort({ legacyId: 1, name: 1 })
		.lean();
	const enabled = await ChallengeSetModel.find({
		categoryId: { $in: categories.map((c) => c._id) },
		enabled: true,
		...shownNow(now),
	}).lean<SetDoc[]>();
	const setIds = enabled.map((s) => s._id);
	const [allSteps, requirements, hosts, events] = await Promise.all([
		ChallengeModel.find(
			{ setId: { $in: setIds } },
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
		ChallengeRequirementModel.find(
			{ setId: { $in: setIds } },
			{ requiredSetId: 1, setId: 1 }
		).lean<RequirementDoc[]>(),
		userViews(enabled.map((s) => s.authorId)),
		EventModel.find(
			{
				_id: {
					$in: enabled.flatMap((s) => (s.eventId ? [s.eventId] : [])),
				},
			},
			{ banner: 1, title: 1 }
		).lean<EventDoc[]>(),
	]);
	return { allSteps, categories, enabled, events, hosts, requirements };
}
