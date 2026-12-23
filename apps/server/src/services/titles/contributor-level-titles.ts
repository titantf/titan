// Contributor level titles (#676): one title per contributor level from 2 up,
// Tinkerer to Architect (@hype/contracts/contributor-levels), from the merged
// pull requests and completed issues the GitHub sync counted on the linked
// account (../github/contributor-levels.ts). A contributor holds exactly
// their level's title: a level-up swaps it, and unlinking GitHub takes it
// back. Level 1 is the Contributor title ("contributor"), which everyone with
// a level keeps next to it, with or without a commit of their own. Nothing
// here equips a title.
//
// ./role-sync.ts grants and takes them back with the other role titles; this
// file says who should hold which. New work moves the level with no staff
// action: the counts change in the GitHub sync, the title at the next
// 15-minute run. Contributors from before these titles existed get theirs in
// a one-time silent backfill of their own (no "New title" notice). Until it
// ran, the per-player sync leaves these titles alone. A level staff set by
// hand (./role-level-rows.ts, #1431) is the least a player has.
import {
	CONTRIBUTOR_LEVELS,
	contributorLevelFor,
	raiseContributorLevel,
} from "@hype/contracts/contributor-levels";
import { CONTRIBUTOR_TAG_COLOR } from "@hype/contracts/linked-accounts";
import { contributorTitleKey } from "@hype/contracts/title-keys";
import { AccountModel, mongoose } from "@hype/db";

import type { TitleDefinitionInput } from "./grants";
import { handSetLevels } from "./role-level-rows";

type ObjectId = mongoose.Types.ObjectId;

export type ContributorLevelTitleKey = `contributor.${number}`;

/** The title key of a contributor level from 2 up: "contributor.3". */
export const contributorLevelTitleKey = (
	level: number
): ContributorLevelTitleKey =>
	contributorTitleKey(level) as ContributorLevelTitleKey;

/** Level 1 has no title here: it is the Contributor title. */
const TITLED_LEVELS = CONTRIBUTOR_LEVELS.filter((step) => step.level > 1);

/** The level title keys, lowest first: "contributor.2" to "contributor.5". */
export const CONTRIBUTOR_LEVEL_TITLE_KEYS: readonly ContributorLevelTitleKey[] =
	TITLED_LEVELS.map((step) => contributorLevelTitleKey(step.level));

/** The title items: the level's name in the Contributor title's colour. */
export const CONTRIBUTOR_LEVEL_TITLE_DEFINITIONS: readonly TitleDefinitionInput[] =
	TITLED_LEVELS.map((step) => ({
		color: CONTRIBUTOR_TAG_COLOR,
		key: contributorLevelTitleKey(step.level),
		text: step.name,
	}));

/** `data_migrations` marker of these titles' one-time backfill. */
export const CONTRIBUTOR_LEVEL_TITLE_BACKFILL_ID =
	"titles-contributor-level-backfill";

type Holder = readonly [ObjectId, ContributorLevelTitleKey | "contributor"];

/**
 * Everyone with a contributor level: the Contributor title, and from level 2
 * their level's own (profile not checked). `only` limits it to some users.
 */
export async function contributorLevelHolders(
	only?: ObjectId[]
): Promise<Holder[]> {
	const [accounts, byHand] = await Promise.all([
		AccountModel.find(
			{
				$or: [
					{ githubMergedPrs: { $gt: 0 } },
					{ githubCompletedIssues: { $gt: 0 } },
				],
				providerId: "github",
				...(only ? { userId: { $in: only } } : {}),
			},
			{ githubCompletedIssues: 1, githubMergedPrs: 1, userId: 1 }
		).lean<
			{
				githubCompletedIssues?: number;
				githubMergedPrs?: number;
				userId: ObjectId;
			}[]
		>(),
		handSetLevels("contributor", only),
	]);
	const counted = new Map(
		accounts.map((account) => [
			String(account.userId),
			contributorLevelFor({
				completedIssues: account.githubCompletedIssues ?? 0,
				mergedPrs: account.githubMergedPrs ?? 0,
			}),
		])
	);
	const everyone = new Set([...counted.keys(), ...byHand.keys()]);
	return [...everyone].flatMap((id): Holder[] => {
		const level = raiseContributorLevel(
			counted.get(id) ?? null,
			byHand.get(id) ?? 0
		);
		if (!level) {
			return [];
		}
		const userId = new mongoose.Types.ObjectId(id);
		const base: Holder = [userId, "contributor"];
		return level.level > 1
			? [base, [userId, contributorLevelTitleKey(level.level)]]
			: [base];
	});
}
