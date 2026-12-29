// The packs of the challenges hub (./hub.ts) as they are stored: the enabled
// categories, their live packs and the steps, rules, hosts and events of those.
// The same for every player.
import {
	ChallengeCategoryModel,
	ChallengeSetModel,
	type mongoose,
} from "@hype/db";

import { SHARE_MS, shareRead } from "../../lib/share-read";
import { type PackReads, startPackReads } from "./pack-reads";
import { shownNow } from "./season-preview";

type Id = mongoose.Types.ObjectId;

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

/** Both at once (#3182), one read for the requests of the same moment. */
const categoriesAndPacks = shareRead(
	(now: Date) =>
		Promise.all([
			ChallengeCategoryModel.find({ enabled: true })
				.sort({ legacyId: 1, name: 1 })
				.lean(),
			ChallengeSetModel.find({ enabled: true, ...shownNow(now) }).lean<
				SetDoc[]
			>(),
		]),
	(a, b) => Math.abs(a.getTime() - b.getTime()) <= SHARE_MS
);

export async function storedPacks(
	now: Date,
	reads: PackReads = startPackReads()
) {
	const [categories, live] = await categoriesAndPacks(now);
	// A pack in a category that is off is left out.
	const shown = new Set(categories.map((c) => String(c._id)));
	const enabled = live.filter((s) => shown.has(String(s.categoryId)));
	const setIds = enabled.map((s) => s._id);
	const [allSteps, requirements, hosts, events] = await Promise.all([
		reads.steps(setIds),
		reads.requirements(setIds),
		reads.hosts(enabled.map((s) => s.authorId)),
		reads.events(enabled.map((s) => s.eventId)),
	]);
	return {
		allSteps,
		categories,
		enabled,
		events,
		hosts: new Map(hosts.map((host) => [host.userId, host])),
		requirements,
	};
}
