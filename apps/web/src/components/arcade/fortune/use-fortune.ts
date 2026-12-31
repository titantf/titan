"use client";

// Fort Fortune data on the client: the game, leaderboard and player queries,
// and one mutation per action. Every action is answered with the new game,
// which replaces the cache at once; an interface that animates a result (the
// reels, a rocket, a crate) reads it from the mutation's answer and may keep
// showing its old numbers until the animation ends. The countdowns are
// display only: when one runs out, fetch again and the server decides.
//
// In a development build, `?fixture=1` answers everything from a local
// fixture instead of the server (see ./fortune-api).
import type { ArcadePlayReward } from "@hype/contracts/arcade-play";
import type {
	FortuneAttackResult,
	FortuneBuildResult,
	FortuneRaidPickResult,
	FortuneSpinResult,
	FortuneState,
} from "@hype/contracts/fortune";
import { type FortuneMap, fortuneMap } from "@hype/contracts/fortune-catalog";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { showPlayReward } from "@/components/arcade/play-reward";
import { useInvalidateMe } from "@/hooks/use-me";
import { countLabel, formatCredits, formatNumber } from "@/lib/format";
import { NEWS_KEY } from "@/lib/live/query-keys";
import { putAnswer, seenAt } from "@/lib/page-answer";
import { toast } from "@/lib/toast";
import { type FortuneApi, type FortuneSend, fortuneApi } from "./fortune-api";
import { replayFailureText, withReplay } from "./fortune-replay";

export { countdown, useSecondsSince } from "@/hooks/use-countdown";

export const FORTUNE_KEY = ["fortune"] as const;
export const FORTUNE_LEADERBOARD_KEY = ["fortune", "leaderboard"] as const;
export const fortunePlayerKey = (steamId: string) =>
	["fortune", "player", steamId] as const;

/** Calls one route of the game (the server's, or the fixture's in a development build). */
const call = async <R>(use: (game: FortuneApi) => Promise<R>): Promise<R> =>
	use(await fortuneApi());

/**
 * The game. Pass the state the page fetched on the server; leave it out in
 * fixture mode, where the first answer comes from the fixture.
 */
export function useFortuneState(initial?: FortuneState) {
	return useQuery({
		initialData: initial,
		initialDataUpdatedAt: initial && seenAt(initial),
		queryFn: () => call((game) => game.state()),
		queryKey: FORTUNE_KEY,
	});
}

export function useFortuneLeaderboard(enabled: boolean) {
	return useQuery({
		enabled,
		queryFn: () => call((game) => game.leaderboard()),
		queryKey: FORTUNE_LEADERBOARD_KEY,
	});
}

/** Another player's map; pass null while none is open. */
export function useFortunePlayer(steamId: string | null) {
	return useQuery({
		enabled: steamId !== null,
		queryFn: () => call((game) => game.player(steamId ?? "")),
		queryKey: fortunePlayerKey(steamId ?? ""),
	});
}

/** The leaderboard and the open player maps, the lists that show stars. */
const isStarList = (query: { queryKey: readonly unknown[] }) =>
	query.queryKey[0] === FORTUNE_KEY[0] &&
	(query.queryKey[1] === "leaderboard" || query.queryKey[1] === "player");

/**
 * A game action: the answer's state replaces the cached game. An answer that
 * never came is sent again with the same key, so the server replays the
 * first result (./fortune-replay). `movesStars` marks an action that changes
 * someone's stars (a build, a repair, a hit), so the leaderboard and any open
 * map are fetched again.
 */
function useFortuneAction<
	V,
	R extends { play?: ArcadePlayReward | null; state: FortuneState },
>(
	fn: (vars: V, send: FortuneSend) => Promise<R>,
	onDone?: (result: R, vars: V) => void,
	movesStars = false
) {
	const queryClient = useQueryClient();
	const invalidateMe = useInvalidateMe();
	return useMutation({
		meta: { refreshed: true },
		mutationFn: (vars: V) =>
			withReplay((idempotencyKey) => fn(vars, { idempotencyKey })),
		onError: (error) => {
			toast.error(replayFailureText(error));
			queryClient.invalidateQueries({ queryKey: FORTUNE_KEY });
		},
		onSuccess: async (result, vars) => {
			await putAnswer(queryClient, FORTUNE_KEY, result.state);
			if (movesStars) {
				queryClient.invalidateQueries({ predicate: isStarList });
			}
			onDone?.(result, vars);
			if (result.play?.dailyGems) {
				invalidateMe(); // the daily task's gems
			}
			showPlayReward(result.play);
		},
	});
}

const coinsText = (coins: number) => `${formatNumber(coins)} coins`;
const creditsText = (cents: number) => formatCredits(cents, { unit: true });

type FortuneReward = NonNullable<FortuneBuildResult["reward"]>;

/** A map reward in words: the credits paid, the XP and what the weekly cap held back. */
function rewardText(reward: FortuneReward): string {
	let text = `${formatNumber(reward.xp)} XP.`;
	if (reward.creditsCents > 0) {
		text = `${creditsText(reward.creditsCents)} and ${text}`;
	}
	if (reward.cappedCents > 0) {
		text += ` This week's credit limit held back ${creditsText(reward.cappedCents)}.`;
	}
	return text;
}

/** The map a build or a repair was made on: the one before the map it unlocked. */
const builtOn = (result: FortuneBuildResult): FortuneMap =>
	fortuneMap(result.state.map.index - (result.nextMapId ? 1 : 0));

/** What the line of a spin did, in one sentence. */
function lineNote({ coins, outcome, state }: FortuneSpinResult): string {
	switch (outcome.kind) {
		case "none":
			return "No win this time.";
		case "coins":
			return `You won ${coinsText(outcome.coins)}.`;
		case "spins":
			return `You won ${countLabel(outcome.spins, "bonus spin")}.`;
		case "shield":
			if (!outcome.added) {
				return `Your Ubers are full, so you got ${coinsText(coins)} instead.`;
			}
			return coins > 0
				? `Uber ready: you hold ${state.shields.count} of ${state.shields.cap}, and got ${coinsText(coins)} for the rest.`
				: `Uber ready: you hold ${state.shields.count} of ${state.shields.cap}.`;
		case "attack":
			return "Three rockets: pick a landmark to attack.";
		case "raid":
			return "Three knives: open the crates of your raid.";
		default:
			return outcome satisfies never;
	}
}

/** What a spin did, and the daily goal when this one reached it. */
export const spinNote = (result: FortuneSpinResult): string =>
	result.starsEarned > 0
		? `${lineNote(result)} Daily goal done: +${countLabel(result.starsEarned, "star")}.`
		: lineNote(result);

/** What a build or a repair did, in one sentence. */
export function buildNote(
	result: FortuneBuildResult,
	repaired: boolean
): string {
	const map = builtOn(result);
	const name =
		map.landmarks.find((landmark) => landmark.id === result.landmarkId)?.name ??
		"the landmark";
	const parts = [
		repaired
			? `Repaired ${name} for ${coinsText(result.spentCoins)}.`
			: `Built ${name} to stage ${result.stage} for ${coinsText(result.spentCoins)}.`,
	];
	if (result.mapComplete) {
		parts.push(
			result.reward
				? `${map.name} is finished: ${rewardText(result.reward)}`
				: `${map.name} is finished.`
		);
	}
	if (result.nextMapId) {
		parts.push(`Next map: ${fortuneMap(result.state.map.index).name}.`);
	}
	return parts.join(" ");
}

/** What an attack did, in one sentence. */
export const attackNote = (result: FortuneAttackResult): string =>
	result.blocked
		? `${result.target.name}'s Uber blocked the attack. You got ${coinsText(result.coinsWon)}.`
		: `You hit ${result.target.name} and got ${coinsText(result.coinsWon)}${
				result.starsEarned > 0
					? ` and ${countLabel(result.starsEarned, "star")}`
					: ""
			}.`;

/** What a crate held, in one sentence. */
export function raidPickNote(result: FortuneRaidPickResult): string {
	const crate =
		result.coins > 0
			? `The crate held ${coinsText(result.coins)}.`
			: "The crate was empty.";
	return result.done
		? `${crate} The raid took ${coinsText(result.totalCoins)} in all.`
		: `${crate} ${countLabel(result.picksLeft, "crate")} left to open.`;
}

/** What the daily bonus gave, in one sentence. */
export const checkInNote = (result: { spins: number }): string =>
	`Checked in: ${countLabel(result.spins, "bonus spin")}.`;

export function useFortuneActions() {
	const queryClient = useQueryClient();
	const invalidateMe = useInvalidateMe();
	const onBuilt = (result: FortuneBuildResult) => {
		if (result.reward) {
			invalidateMe();
		}
	};

	// The interface shows what every action did itself, on the machine's line
	// and in the map (spinNote, buildNote, checkInNote, attackNote and
	// raidPickNote give the sentences), so nothing here raises a toast.
	// A toast would also cover the top strip on a phone.
	const spin = useFortuneAction(
		(bet: number, send: FortuneSend) => call((game) => game.spin(bet, send)),
		(result) => {
			if (result.starsEarned > 0) {
				queryClient.invalidateQueries({ predicate: isStarList });
			}
		}
	);
	const attack = useFortuneAction(
		(landmarkId: string, send: FortuneSend) =>
			call((game) => game.attack(landmarkId, send)),
		undefined,
		true
	);
	const attackTarget = useFortuneAction((steamId: string, send: FortuneSend) =>
		call((game) => game.attackTarget(steamId, send))
	);
	const raidPick = useFortuneAction((spot: number, send: FortuneSend) =>
		call((game) => game.raidPick(spot, send))
	);
	const readHits = useFortuneAction((_: undefined, send: FortuneSend) =>
		call((game) => game.readHits(send))
	);
	const build = useFortuneAction(
		(landmarkId: string, send: FortuneSend) =>
			call((game) => game.build(landmarkId, send)),
		onBuilt,
		true
	);
	const repair = useFortuneAction(
		(landmarkId: string, send: FortuneSend) =>
			call((game) => game.repair(landmarkId, send)),
		onBuilt,
		true
	);
	const checkIn = useFortuneAction(
		(_: undefined, send: FortuneSend) => call((game) => game.checkIn(send)),
		() => {
			queryClient.invalidateQueries({ queryKey: NEWS_KEY });
		}
	);

	return {
		attack,
		attackTarget,
		build,
		checkIn,
		raidPick,
		readHits,
		repair,
		spin,
	};
}

export type FortuneActions = ReturnType<typeof useFortuneActions>;
