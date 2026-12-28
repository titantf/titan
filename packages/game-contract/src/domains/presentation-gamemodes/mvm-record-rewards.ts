// What a finished MvM run pays on top of its rating (#1980): a new best time of
// the player (PR), a new best of everyone (WR), players passed on the board,
// wave bests, and the first time a player gets 2 to 5 stars on a mission. Every
// number is in ./mvm-record-numbers, the functions below only apply and say it.
// The server gives the rewards (`mvm.mission.complete`); the game, the run's
// page and the notification show the lines of `mvmRewardLines`.
import { z } from "zod";
import { MVM_RECORD_REWARDS } from "./mvm-record-numbers";

export { MVM_RECORD_REWARDS } from "./mvm-record-numbers";

export const MVM_REWARD_KINDS = [
	"pr",
	"wr",
	"passed",
	"waves",
	"star",
	"map",
] as const;
export type MvmRewardKind = (typeof MVM_REWARD_KINDS)[number];

/** One reward of one player for one run. */
export const MvmRunReward = z.object({
	/** The rarity of the chest it gave. */
	chest: z.string().optional(),
	kind: z.enum(MVM_REWARD_KINDS),
	/** `passed`: how many players. */
	passed: z.number().int().optional(),
	/** `passed`: the place of the run on its board. */
	place: z.number().int().optional(),
	/** `pr` and `wr`: how much faster than the time before; none for a first time. */
	seconds: z.number().optional(),
	/** `star`: which of 2 to 5. */
	star: z.number().int().optional(),
	/** `waves`: new best times of the player, and of everyone. */
	wavePrs: z.number().int().optional(),
	waveWrs: z.number().int().optional(),
	/** The XP it gave, boosts included. */
	xp: z.number().optional(),
});
export type MvmRunReward = z.infer<typeof MvmRunReward>;

/** The XP of a reward, a share of the mission's normal XP. */
export function mvmRecordShare(reward: MvmRunReward): number {
	const { passed, pr, waves, wr } = MVM_RECORD_REWARDS;
	switch (reward.kind) {
		case "pr":
			return pr.xp;
		case "wr":
			return wr.xp;
		case "passed":
			return Math.min(passed.most, (reward.passed ?? 0) * passed.xp);
		case "waves":
			return Math.min(
				waves.most,
				(reward.wavePrs ?? 0) * waves.pr + (reward.waveWrs ?? 0) * waves.wr
			);
		default:
			return 0; // stars and maps give a chest
	}
}

/** What a place at the end of the week pays, or undefined below the last one. */
export const mvmWeeklyReward = (place: number) =>
	MVM_RECORD_REWARDS.weekly.places.find(({ to }) => place <= to);

const many = (n: number, what: string) => `${n} ${what}${n === 1 ? "" : "s"}`;

/** "1 and 2", "1, 2 and 3". */
const listed = (parts: readonly (number | string)[]): string =>
	parts.length > 1
		? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`
		: String(parts[0] ?? "");

/** "1st", "2nd", "3rd", "4th", "11th". */
export function placeText(place: number): string {
	const teen = place % 100 >= 11 && place % 100 <= 13;
	const end = teen ? undefined : { 1: "st", 2: "nd", 3: "rd" }[place % 10];
	return `${place}${end ?? "th"}`;
}

const MINUTE = 60;
const HOUR = 3600;

/** "0.25 s faster", "12.4 s faster", "1 min 35 s faster", "1 h 2 min faster". */
export function fasterText(seconds: number): string {
	const short = Number(seconds.toFixed(seconds < 1 ? 3 : 1));
	if (short < MINUTE) {
		return `${short} s faster`;
	}
	const whole = Math.round(seconds);
	const parts =
		whole < HOUR
			? [`${Math.floor(whole / MINUTE)} min`, `${whole % MINUTE} s`]
			: [
					`${Math.floor(whole / HOUR)} h`,
					`${Math.floor((whole % HOUR) / MINUTE)} min`,
				];
	return `${parts.filter((part) => !part.startsWith("0 ")).join(" ")} faster`;
}

/** What the player did for it. */
function doneFor(reward: MvmRunReward): string {
	const { passed = 0, place, seconds, wavePrs = 0, waveWrs = 0 } = reward;
	switch (reward.kind) {
		case "pr":
			return seconds === undefined
				? "New PR, first time here"
				: `New PR, ${fasterText(seconds)}`;
		case "wr":
			return seconds === undefined
				? "New WR"
				: `New WR, ${fasterText(seconds)}`;
		case "passed":
			return `Passed ${many(passed, "player")}${place ? `, now ${placeText(place)}` : ""}`;
		case "waves":
			return [
				...(waveWrs > 0 ? [many(waveWrs, "wave WR")] : []),
				...(wavePrs > 0 ? [many(wavePrs, "wave PR")] : []),
			].join(", ");
		case "star":
			return `First ${reward.star} stars on this mission`;
		default:
			return "5 stars on every mission of this map";
	}
}

const VOWEL_FIRST = /^[AEIOU]/;

/** What it gave: "+500 XP and an Epic Chest". */
export function mvmRewardText({
	chest,
	xp,
}: Pick<MvmRunReward, "chest" | "xp">): string {
	const article = VOWEL_FIRST.test(chest ?? "") ? "an" : "a";
	return [
		...(xp ? [`+${Math.round(xp).toLocaleString("en-US")} XP`] : []),
		...(chest ? [`${article} ${chest} Chest`] : []),
	].join(" and ");
}

/**
 * The rewards of one player in words, one line each: "New PR, 12.4 s faster:
 * +500 XP". Stars reached together share a line.
 */
export function mvmRewardLines(rewards: readonly MvmRunReward[]): string[] {
	const stars = rewards.filter(({ kind }) => kind === "star");
	const lines = rewards.flatMap((reward) => {
		if (reward.kind === "star" && stars.length > 1) {
			return reward === stars[0]
				? [
						`First ${listed(stars.map(({ star = 0 }) => star))} stars on this mission: ${listed(stars.map(({ chest = "" }) => chest))} Chest`,
					]
				: [];
		}
		const got = mvmRewardText(reward);
		return [got ? `${doneFor(reward)}: ${got}` : doneFor(reward)];
	});
	return lines;
}
