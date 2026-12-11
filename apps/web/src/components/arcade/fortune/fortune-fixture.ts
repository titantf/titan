// Fort Fortune's fixture: the whole game in the browser's memory, for
// building the interface without a server. Development builds only (see
// ./fortune-api, the one place that loads it). It runs the same pure rules as
// the server (@hype/contracts/fortune-board), so every answer has the exact
// shape and the same numbers; the other players are made up.
//
// Query (with `?fixture=1`):
//   line=attack|raid|shield|spins|coins|jackpot|none   every spin lands this line
//   coins=<number>                                     coins to start with
//   map=<0 to 9>                                       map to start on
//   paid=<cents>                                       credits already paid this week
import { farmWeeklyPay, farmWeekState } from "@hype/contracts/farm-catalog";
import type { FortunePending, FortuneState } from "@hype/contracts/fortune";
import type {
	FortuneBoardCore,
	FortuneBuilt,
} from "@hype/contracts/fortune-board";
import {
	fortuneBoardState,
	fortuneBuild,
	fortuneCheckIn,
	fortuneEmptyLandmarks,
	fortuneLevel,
	fortuneMapState,
	fortuneNewBoard,
	fortuneRepair,
	fortuneReward,
	fortuneSettleLine,
	fortuneSpendBet,
	fortuneStars,
	fortuneTargetMap,
} from "@hype/contracts/fortune-board";
import {
	FORTUNE_LAST_MAP,
	FORTUNE_RULES,
	fortuneLandmarkIndex,
	fortuneMap,
	isFortuneBet,
} from "@hype/contracts/fortune-catalog";
import {
	fortuneAttackCoins,
	fortuneOpenCrate,
	fortuneStrike,
} from "@hype/contracts/fortune-combat";
import type { FortuneErrorCode } from "@hype/contracts/fortune-errors";
import { FortuneRuleError } from "@hype/contracts/fortune-errors";
import {
	fortuneLine,
	fortunePaylines,
	fortuneRaidable,
	fortuneRaidCrates,
	fortuneRaidPairDailyCap,
	fortuneRaidPot,
	fortuneRaidWeeklyCap,
	fortuneRollReels,
} from "@hype/contracts/fortune-rules";
import { ApiError } from "@/lib/api-client";
import type { FortuneApi } from "./fortune-api";
import type { Rival } from "./fortune-fixture-data";
import {
	FIXTURE_LINES,
	FIXTURE_ME,
	fixtureCard,
	fixtureHits,
	fixtureRivals,
} from "./fortune-fixture-data";

type Pending =
	| { bet: number; expiresAt: number; kind: "attack"; targetId: string }
	| {
			bet: number;
			crates: number[];
			expiresAt: number;
			kind: "raid";
			opened: number[];
			stash: number;
			targetId: string;
	  };

const draw = (stops: number) => Math.floor(Math.random() * stops);

function shuffled<T>(list: readonly T[]): T[] {
	const out = [...list];
	for (let i = out.length - 1; i > 0; i -= 1) {
		const j = draw(i + 1);
		[out[i], out[j]] = [out[j] as T, out[i] as T];
	}
	return out;
}

const fail = (code: FortuneErrorCode): never => {
	throw new FortuneRuleError(code);
};

/** The game's moves, answered at once (`served` turns them into calls). */
type Moves = {
	[K in keyof FortuneApi]: (
		...args: Parameters<FortuneApi[K]>
	) => Awaited<ReturnType<FortuneApi[K]>>;
};

/** A refused move as the API answers it. */
const asApiError = (error: unknown): unknown =>
	error instanceof FortuneRuleError
		? new ApiError(error.status, error.code, error.message)
		: error;

function createFixture(search: string): FortuneApi {
	const params = new URLSearchParams(search);
	const forced = FIXTURE_LINES[params.get("line") ?? ""];
	const startMap = Math.min(
		FORTUNE_LAST_MAP,
		Math.max(0, Math.trunc(Number(params.get("map")) || 0))
	);
	const players = fixtureRivals();
	const [soldier, medic, engineer] = players as [Rival, Rival, Rival, Rival];
	let core: FortuneBoardCore = {
		...fortuneNewBoard(Date.now()),
		coins: Math.max(0, Math.trunc(Number(params.get("coins") ?? 5000) || 0)),
		landmarks: fortuneEmptyLandmarks(),
		mapIndex: startMap,
		mapsDone: startMap,
	};
	const place = (next: FortuneBoardCore) => {
		core = next;
	};
	let pending: Pending | null = null;
	/** Credits paid this week under the cap shared with Titan Farm. */
	let paidCents = Math.max(0, Math.trunc(Number(params.get("paid")) || 0));
	let unread = 2;
	let spinCount = 0;
	const hits = fixtureHits(startMap, soldier, medic);

	const rival = (steamId: string): Rival =>
		players.find((p) => p.steamId === steamId) ?? fail("PLAYER_NOT_FOUND");

	/** Friends and players who hit you, without the current target. */
	const switchable = (targetId: string): Rival[] => {
		const avengers = hits.filter((h) => h.canRevenge).map((h) => h.by.steamId);
		return players.filter(
			(p) =>
				p.steamId !== targetId &&
				(p === engineer || avengers.includes(p.steamId))
		);
	};

	function pendingView(now: number): FortunePending | null {
		if (!pending) {
			return null;
		}
		const target = rival(pending.targetId);
		const expiresInSeconds = Math.max(
			0,
			Math.ceil((pending.expiresAt - now) / 1000)
		);
		if (pending.kind === "attack") {
			return {
				bet: pending.bet,
				canSwitch: switchable(target.steamId).map(fixtureCard),
				expiresInSeconds,
				kind: "attack",
				map: fortuneTargetMap(target.mapIndex, target.landmarks),
				target: fixtureCard(target),
			};
		}
		const { crates, opened } = pending;
		return {
			bet: pending.bet,
			expiresInSeconds,
			kind: "raid",
			mapId: fortuneMap(target.mapIndex).id,
			opened: opened.map((spot) => ({ coins: crates[spot] ?? 0, spot })),
			picks: FORTUNE_RULES.raidPicks,
			spots: crates.length,
			stashCoins: pending.stash,
			target: fixtureCard(target),
		};
	}

	/** Closes a raid: what was not taken goes back to the target. */
	function closeRaid(raid: Extract<Pending, { kind: "raid" }>) {
		const taken = raid.opened.reduce(
			(sum, s) => sum + (raid.crates[s] ?? 0),
			0
		);
		const pot = raid.crates.reduce((sum, coins) => sum + coins, 0);
		rival(raid.targetId).coins += pot - taken;
		pending = null;
	}

	/** A pending action past its time plays itself, as on the server. */
	function expire(now: number) {
		if (!pending || now < pending.expiresAt) {
			return;
		}
		if (pending.kind === "raid") {
			closeRaid(pending);
			return;
		}
		core = {
			...core,
			coins: core.coins + fortuneAttackCoins(true, core.mapIndex, pending.bet),
		};
		pending = null;
	}

	const state = (now: number): FortuneState => ({
		...fortuneBoardState(core, now),
		hits: { items: hits, unread },
		pending: pendingView(now),
		week: farmWeekState(paidCents, new Date(now)),
	});

	function startPending(kind: "attack" | "raid", bet: number, now: number) {
		const expiresAt = now + FORTUNE_RULES.pendingMs;
		if (kind === "attack") {
			pending = { bet, expiresAt, kind, targetId: soldier.steamId };
			return;
		}
		const target = medic;
		const pot = fortuneRaidPot({
			attackerMapIndex: core.mapIndex,
			bet,
			pairLeft: fortuneRaidPairDailyCap(core.mapIndex),
			stash: target.coins,
			targetMapIndex: target.mapIndex,
			weekLeft: fortuneRaidWeeklyCap(core.mapIndex),
		});
		const stash = fortuneRaidable(target.coins, target.mapIndex);
		target.coins -= pot;
		pending = {
			bet,
			crates: shuffled(fortuneRaidCrates(pot)),
			expiresAt,
			kind,
			opened: [],
			stash,
			targetId: target.steamId,
		};
	}

	function built(landmarkId: string, result: FortuneBuilt, now: number) {
		const mapComplete = result.finishedMapIndex !== null;
		const moved = mapComplete && result.core.mapIndex !== core.mapIndex;
		place(result.core);
		const pay = farmWeeklyPay(paidCents, result.creditsCents);
		paidCents += pay;
		return {
			landmarkId,
			mapComplete,
			nextMapId: moved ? fortuneMap(core.mapIndex).id : null,
			reward: fortuneReward(result, pay),
			spentCoins: result.spentCoins,
			stage: result.stage,
			stageBefore: result.stageBefore,
			state: state(now),
		};
	}

	const myLandmark = (landmarkId: string): number => {
		const index = fortuneLandmarkIndex(fortuneMap(core.mapIndex), landmarkId);
		return index < 0 ? fail("LANDMARK_NOT_FOUND") : index;
	};

	const moves: Moves = {
		attack: (landmarkId) => {
			const now = Date.now();
			const attack = pending?.kind === "attack" ? pending : null;
			if (!attack) {
				return fail("NO_PENDING_ATTACK");
			}
			const target = rival(attack.targetId);
			const index = fortuneLandmarkIndex(
				fortuneMap(target.mapIndex),
				landmarkId
			);
			const struck = fortuneStrike(target, index);
			const coinsWon = fortuneAttackCoins(
				struck.blocked,
				core.mapIndex,
				attack.bet
			);
			target.landmarks = struck.landmarks;
			target.shields = struck.shields;
			core = { ...core, coins: core.coins + coinsWon };
			for (const hit of hits) {
				if (hit.by.steamId === target.steamId) {
					hit.canRevenge = false;
				}
			}
			pending = null;
			return {
				blocked: struck.blocked,
				coinsWon,
				damagedAfter: struck.damagedAfter,
				landmarkId,
				shieldsLeft: struck.blocked ? struck.shields : null,
				stageAfter: struck.stageAfter,
				state: state(now),
				target: fixtureCard(target),
			};
		},
		attackTarget: (steamId) => {
			const now = Date.now();
			const attack = pending?.kind === "attack" ? pending : null;
			if (!attack) {
				return fail("NO_PENDING_ATTACK");
			}
			if (steamId === FIXTURE_ME.steamId) {
				return fail("CANNOT_TARGET_SELF");
			}
			const target = rival(steamId);
			if (
				target.steamId !== attack.targetId &&
				!switchable(attack.targetId).includes(target)
			) {
				return fail("TARGET_NOT_ALLOWED");
			}
			attack.targetId = target.steamId;
			const view = pendingView(now);
			if (view?.kind !== "attack") {
				return fail("NO_PENDING_ATTACK");
			}
			return { pending: view, state: state(now) };
		},
		build: (landmarkId) => {
			const now = Date.now();
			return built(landmarkId, fortuneBuild(core, myLandmark(landmarkId)), now);
		},
		checkIn: () => {
			const now = Date.now();
			const result = fortuneCheckIn(core, now);
			place(result.core);
			return { spins: result.spins, state: state(now) };
		},
		leaderboard: () => {
			const stars = fortuneStars(core.mapIndex, core.landmarks);
			const rows = [
				...players.map((p) => ({
					mapId: fortuneMap(p.mapIndex).id,
					player: fixtureCard(p),
					stars: fortuneStars(p.mapIndex, p.landmarks),
				})),
				{
					mapId: fortuneMap(core.mapIndex).id,
					player: {
						avatarUrl: "",
						level: fortuneLevel(core.mapsDone),
						...FIXTURE_ME,
					},
					stars,
				},
			]
				.sort((a, b) => b.stars - a.stars)
				.map((row, i) => ({ ...row, rank: i + 1 }));
			return {
				me: {
					rank:
						rows.find((r) => r.player.steamId === FIXTURE_ME.steamId)?.rank ??
						1,
					stars,
				},
				rows,
			};
		},
		player: (steamId) => {
			const target = rival(steamId);
			return {
				map: fortuneMapState(target.mapIndex, target.landmarks),
				player: fixtureCard(target),
			};
		},
		raidPick: (spot) => {
			const now = Date.now();
			const raid = pending?.kind === "raid" ? pending : null;
			if (!raid) {
				return fail("NO_PENDING_RAID");
			}
			const opened = fortuneOpenCrate(raid.crates, raid.opened, spot);
			raid.opened = [...raid.opened, spot];
			core = { ...core, coins: core.coins + opened.coins };
			if (opened.done) {
				closeRaid(raid);
			}
			return {
				coins: opened.coins,
				done: opened.done,
				picksLeft: opened.picksLeft,
				revealed: opened.done
					? raid.crates.map((coins, s) => ({ coins, spot: s }))
					: null,
				spot,
				state: state(now),
				totalCoins: opened.totalCoins,
			};
		},
		readHits: () => {
			unread = 0;
			return { state: state(Date.now()) };
		},
		repair: (landmarkId) => {
			const now = Date.now();
			return built(
				landmarkId,
				fortuneRepair(core, myLandmark(landmarkId)),
				now
			);
		},
		spin: (bet) => {
			const now = Date.now();
			if (!isFortuneBet(bet)) {
				throw new ApiError(400, "VALIDATION_ERROR", "Invalid input");
			}
			if (pending) {
				return fail("PENDING_ACTION");
			}
			const spent = fortuneSpendBet(core, bet, now);
			const reels = forced ?? fortuneRollReels(draw);
			const line = fortuneLine(reels);
			const settled = fortuneSettleLine(spent, line, bet, now, true);
			spinCount += 1;
			place(settled.core);
			if (
				settled.outcome.kind === "attack" ||
				settled.outcome.kind === "raid"
			) {
				startPending(settled.outcome.kind, bet, now);
			}
			return {
				bet,
				coins: settled.coins,
				outcome: settled.outcome,
				paylines: fortunePaylines(reels, line),
				reels,
				spinId: `fixture-${now.toString(36)}-${spinCount}`,
				state: state(now),
			};
		},
		state: () => state(Date.now()),
	};

	/** Every call: a short wait like the network's, expiry first, rule errors as API errors. */
	const served =
		<A extends unknown[], R>(move: (...args: A) => R) =>
		async (...args: A): Promise<R> => {
			await new Promise((resolve) => setTimeout(resolve, 120));
			expire(Date.now());
			try {
				return structuredClone(move(...args));
			} catch (error) {
				throw asApiError(error);
			}
		};

	return {
		attack: served(moves.attack),
		attackTarget: served(moves.attackTarget),
		build: served(moves.build),
		checkIn: served(moves.checkIn),
		leaderboard: served(moves.leaderboard),
		player: served(moves.player),
		raidPick: served(moves.raidPick),
		readHits: served(moves.readHits),
		repair: served(moves.repair),
		spin: served(moves.spin),
		state: served(moves.state),
	};
}

let fixture: { api: FortuneApi; search: string } | undefined;

/** The fixture game of this page load (one game per query string). */
export function fixtureApi(search: string): FortuneApi {
	if (fixture?.search !== search) {
		fixture = { api: createFixture(search), search };
	}
	return fixture.api;
}
