// Shared setup of the Fort Fortune tests: players with profiles, an RNG that
// lands the reels on chosen faces, boards moved to a state, follows, and
// parallel calls.
import { expect } from "bun:test";
import { fortuneNewBoard, fortuneStars } from "@hype/contracts/fortune-board";
import type { FortuneSymbol } from "@hype/contracts/fortune-catalog";
import {
	FORTUNE_REEL_STOPS,
	FORTUNE_RULES,
} from "@hype/contracts/fortune-catalog";
import { fortuneSymbolAt } from "@hype/contracts/fortune-rules";
import { utcDay, utcWeek } from "@hype/contracts/utc-day";
import {
	FortuneBoardModel,
	FortuneHitModel,
	mongoose,
	ProfileModel,
} from "@hype/db";
import type { Oid } from "../commerce/test-helpers";
import { makeUser } from "../commerce/test-helpers";
import type { Board, StoredPending } from "./board";
import { coreFields } from "./board";
import type { FortuneOptions, FortuneRng } from "./context";

export { befriend } from "../farm/test-helpers";

export const HOUR_MS = 3_600_000;
export const DAY_MS = 24 * HOUR_MS;
/** Wednesday 2 Dec 2026, 10:00 UTC. */
export const T0 = new Date(Date.UTC(2026, 11, 2, 10, 0, 0));
export const at = (ms: number) => new Date(T0.getTime() + ms);

/** The first stop of the strip that shows `symbol`. */
export function stopOf(symbol: FortuneSymbol): number {
	for (let stop = 0; stop < FORTUNE_REEL_STOPS; stop += 1) {
		if (fortuneSymbolAt(stop) === symbol) {
			return stop;
		}
	}
	throw new Error(`No stop shows ${symbol}`);
}

/** A line that pays nothing. */
export const BLANK: FortuneSymbol[] = ["rocket", "knife", "uber"];

/**
 * An RNG whose reel draws land on `lines`, one line per spin (then blank
 * lines); every other draw (targets, crate shuffle) takes the lowest value.
 */
export function rolls(...lines: FortuneSymbol[][]): FortuneRng {
	const stops = lines.flat().map(stopOf);
	let blank = 0;
	return {
		int: (min, max) => {
			if (min === 0 && max === FORTUNE_REEL_STOPS) {
				const next = stops.shift();
				if (next !== undefined) {
					return next;
				}
				const symbol = BLANK[blank % BLANK.length] as FortuneSymbol;
				blank += 1;
				return stopOf(symbol);
			}
			return min;
		},
	};
}

export const opts = (now: Date, rng: FortuneRng = rolls()): FortuneOptions => ({
	now,
	rng,
});

export async function player() {
	const userId = await makeUser();
	const steamId =
		(await ProfileModel.findOne({ userId }, { steamId: 1 }).lean())?.steamId ??
		"";
	return { id: String(userId), steamId, userId };
}

export type Player = Awaited<ReturnType<typeof player>>;

export interface BoardSetup {
	coins?: number;
	firstSpinAt?: Date | null;
	hitsUnread?: number;
	landmarks?: { damaged: boolean; stage: number }[];
	lastHitAt?: Date | null;
	lastSpinAt?: Date | null;
	mapIndex?: number;
	mapsDone?: number;
	pending?: StoredPending | null;
	shields?: number;
	spins?: number;
	spinsAt?: Date;
}

/** Writes a board straight to the database (setup only; the rules are under test elsewhere). */
export async function setBoard(
	p: Player,
	fields: BoardSetup = {},
	now = T0
): Promise<Board> {
	const fresh = coreFields(fortuneNewBoard(now.getTime()));
	// The leaderboard sorts by the stored stars: keep them in step with the landmarks.
	const set: Record<string, unknown> = fields.landmarks
		? {
				...fields,
				stars: fortuneStars(fields.mapIndex ?? 0, fields.landmarks),
			}
		: { ...fields };
	const board = await FortuneBoardModel.findOneAndUpdate(
		{ userId: p.userId },
		{
			...(Object.keys(set).length > 0 ? { $set: set } : {}),
			$setOnInsert: {
				...Object.fromEntries(
					Object.entries(fresh).filter(([key]) => !(key in set))
				),
				steamId: p.steamId,
				userId: p.userId,
			},
		},
		{ returnDocument: "after", upsert: true }
	).lean<Board>();
	if (!board) {
		throw new Error("board not written");
	}
	return board;
}

/** Landmarks at the given stages (none damaged). */
export const built = (...stages: number[]) =>
	stages.map((stage) => ({ damaged: false, stage }));

/** A player the server may pick: played for days, spun an hour ago, `fields` on top. */
export const veteran = (fields: BoardSetup = {}): BoardSetup => ({
	firstSpinAt: at(-3 * DAY_MS),
	landmarks: built(1, 1, 1, 0, 0),
	lastSpinAt: at(-HOUR_MS),
	...fields,
});

/** A player with a board the server may pick. */
export async function rival(fields: BoardSetup = {}) {
	const p = await player();
	await setBoard(p, veteran(fields));
	return p;
}

export const boardOf = (userId: Oid) =>
	FortuneBoardModel.findOne({ userId }).lean<Board>();

export const hitsOn = (targetId: Oid) =>
	FortuneHitModel.find({ targetId }).sort({ createdAt: 1 }).lean();

/**
 * Empties the game's collections: the server picks targets among every
 * board, so each test starts with only the players it made.
 */
export async function resetFortune(): Promise<void> {
	await FortuneBoardModel.deleteMany({});
	await FortuneHitModel.deleteMany({});
}

/** A hit row of `attacker` on `target` at `when` (setup of caps, cooldowns and revenge). */
export const hitBy = (
	attacker: Player,
	target: Player,
	when: Date,
	fields: {
		coinsLost?: number;
		kind?: "attack" | "raid";
		revengedAt?: Date;
	} = {}
) =>
	FortuneHitModel.create({
		attackerId: attacker.userId,
		coinsLost: fields.coinsLost ?? 0,
		createdAt: when,
		day: utcDay(when),
		kind: fields.kind ?? "attack",
		landmarkId: fields.kind === "raid" ? null : "red-fort",
		mapId: "2fort",
		pendingId: new mongoose.Types.ObjectId(),
		revengedAt: fields.revengedAt ?? null,
		targetId: target.userId,
		week: utcWeek(when),
	});

/** A pending attack on `target`, as a spin would store it. */
export const pendingAttack = (
	target: Oid,
	bet = 1,
	startedAt = T0
): StoredPending => ({
	bet,
	crates: [],
	expiresAt: new Date(startedAt.getTime() + FORTUNE_RULES.pendingMs),
	id: new mongoose.Types.ObjectId(),
	kind: "attack",
	opened: [],
	startedAt,
	stash: 0,
	targetId: target,
});

/** Runs `n` calls at once; returns how many passed and the codes of the rest. */
export async function race<T>(n: number, call: (i: number) => Promise<T>) {
	const settled = await Promise.allSettled(
		Array.from({ length: n }, (_, i) => call(i))
	);
	const codes = settled.flatMap((s) =>
		s.status === "rejected"
			? [String((s.reason as { code?: unknown }).code ?? "TX")]
			: []
	);
	return { codes, ok: settled.length - codes.length };
}

/** Every code is one of `allowed` ("TX": a transaction that gave up on conflicts). */
export const onlyCodes = (codes: string[], allowed: string[]) => {
	for (const code of codes) {
		expect([...allowed, "TX"]).toContain(code);
	}
};
