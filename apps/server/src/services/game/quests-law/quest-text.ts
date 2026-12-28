// A daily contract (quest) as players get it: what can be done of an `outlive`
// quest (./outlive-quests.ts), who counts as an enemy (real players only, unless
// it is about robots: @hype/contracts/law-bots), what the dispenser quest asks and
// the right name of a robot.
// The rows stay as imported; the game and the website read them through here.
import { botTask } from "@hype/contracts/law-bots";
import { type LawFilter, LawFilterSchema } from "@hype/game-contract";

import { isStepOnHold } from "../challenges-contracts/game-fit";
import { doableQuest, neverCounts } from "./outlive-quests";

const DISPENSER_TEXT = "Heal from Dispensers";
export const DISPENSER_WORDS = "Heal Teammates with Dispensers as Engineer";

/**
 * "Heal from Dispensers" counts the healing an Engineer gives to teammates.
 * It read as standing at a dispenser, which never counted (titantf/titan#1586).
 */
const wordsOf = (code: string, text: string) =>
	code === "heal" && text.trim() === DISPENSER_TEXT ? DISPENSER_WORDS : text;

/** The name in an imported rule, and the robot's real one (titantf/titan#3233). */
const WRONG_ROBOT = "Extended Buffed Soldier";
const RIGHT_ROBOT = "Extended Buff Soldier";

/** The same filter, or one with the name the robot has in the missions. */
const robotNameOf = (filter: LawFilter): LawFilter =>
	filter.target?.name?.value === WRONG_ROBOT
		? {
				...filter,
				target: {
					...filter.target,
					name: { ...filter.target.name, value: RIGHT_ROBOT },
				},
			}
		: filter;

/**
 * A contract only for Titan+ members says so in front of its words (#370): in
 * game it stands beside a normal one with the same objective.
 */
export const plusWords = (
	text: string,
	plusOnly: boolean | null | undefined
): string => (plusOnly && text.trim() ? `Titan+: ${text}` : text);

/** What stands in front of a sponsored quest: who pays, and how much (#174). */
export const sponsorPrefix = (sponsor: {
	cents: number;
	name: string;
}): string =>
	`Sponsored by ${sponsor.name}, $${(sponsor.cents / 100).toFixed(2)}: `;

/**
 * A sponsored quest names its sponsor and reward in its words: the game's own
 * menus only know XP, gems and battle pass XP.
 */
export const sponsorWords = (
	text: string,
	sponsor: { cents: number; name: string } | null | undefined
): string => (sponsor ? sponsorPrefix(sponsor) + text : text);

/**
 * Can a player do this quest at all? One nobody can is never handed out, nor
 * one whose rule is on hold.
 */
export const canBeDone = (code: string, filter: unknown): boolean =>
	!(isStepOnHold(filter) || neverCounts(code, filter));

/** The quest with the rule that counts and the text that says it. */
export function playerQuest<
	T extends { description?: string | null; filter?: unknown },
>(code: string, stored: T): T {
	const quest = doableQuest(code, stored);
	const text = wordsOf(code, quest.description ?? "");
	const parsed = LawFilterSchema.safeParse(quest.filter ?? {});
	// A filter that cannot be read is left alone: it counts nothing.
	const read = parsed.success
		? botTask({ filter: robotNameOf(parsed.data), module: code, text })
		: { filter: null, text };
	const counts = parsed.success && read.filter !== parsed.data;
	if (!counts && read.text === (quest.description ?? "")) {
		return quest;
	}
	return {
		...quest,
		description: read.text,
		...(counts ? { filter: read.filter } : {}),
	};
}
