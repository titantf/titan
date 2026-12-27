"use client";

import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";

import {
	PING_LAST_GOOD_MS,
	PING_MISSES_BEFORE_DOWN,
	type PingSummary,
	summarisePing,
} from "./grade";
import { PingBlockedError, probe } from "./probe";

type GoodReading = PingSummary & { at: number };

export type PingReading =
	| (GoodReading & { status: "ok" })
	/**
	 * `last` is the good reading before this one, shown until the new one
	 * lands; `fails` the readings in a row before it that got no answer.
	 */
	| { fails?: number; last?: GoodReading; status: "measuring" }
	/**
	 * No answer. `fails` counts misses in a row (missing: as many as it takes
	 * to count as down); `last` is the good reading before them (#942).
	 */
	| { at: number; fails?: number; last?: GoodReading; status: "failed" }
	/** The browser or an extension refused the request (#942). */
	| { at: number; status: "blocked" };

export type PingReadings = ReadonlyMap<string, PingReading>;

/** A reading is trusted this long; then the next check measures again (~30 s, #942). */
const FRESH_MS = 30_000;
const RECHECK_MS = 5000;
/** Two at a time: more would fight for the line and inflate each other. */
const MAX_ACTIVE = 2;
const CACHE_KEY = "hype:pings:v1";

const EMPTY: PingReadings = new Map();
let snapshot: PingReadings = EMPTY;
let loaded = false;
let active = 0;
const queue: string[] = [];
const listeners = new Set<() => void>();

function set(target: string, reading: PingReading) {
	const next = new Map(snapshot);
	next.set(target, reading);
	snapshot = next;
	for (const fn of listeners) {
		fn();
	}
}

/** Readings from earlier pages of this visit: shown at once, then refreshed. */
function loadCache() {
	if (loaded || typeof window === "undefined") {
		return;
	}
	loaded = true;
	try {
		const raw = window.sessionStorage.getItem(CACHE_KEY);
		const saved = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
		const next = new Map(snapshot);
		for (const [target, value] of Object.entries(saved)) {
			const v = value as Partial<PingSummary & { at: number }>;
			if (typeof v?.ms === "number" && typeof v.at === "number") {
				next.set(target, {
					at: v.at,
					jitter: Number(v.jitter) || 0,
					ms: v.ms,
					samples: Number(v.samples) || 1,
					status: "ok",
				});
			}
		}
		snapshot = next;
	} catch {
		// private mode or a broken entry: start empty
	}
}

function saveCache() {
	try {
		const out: Record<string, PingSummary & { at: number }> = {};
		for (const [target, r] of snapshot) {
			if (r.status === "ok") {
				out[target] = {
					at: r.at,
					jitter: r.jitter,
					ms: r.ms,
					samples: r.samples,
				};
			}
		}
		window.sessionStorage.setItem(CACHE_KEY, JSON.stringify(out));
	} catch {
		// storage is full or off: the readings still live in memory
	}
}

/** The good reading worth keeping on screen, if a recent one exists. */
function lastGood(r: PingReading | undefined): GoodReading | undefined {
	let last: GoodReading | undefined;
	if (r?.status === "ok") {
		last = r;
	} else if (r?.status === "failed" || r?.status === "measuring") {
		({ last } = r);
	}
	if (!last || Date.now() - last.at > PING_LAST_GOOD_MS) {
		return undefined;
	}
	return {
		at: last.at,
		jitter: last.jitter,
		ms: last.ms,
		samples: last.samples,
	};
}

/** Misses in a row so far; an old reading without a count counts as down. */
const missesOf = (r: PingReading | undefined): number =>
	r?.status === "failed" ? (r.fails ?? PING_MISSES_BEFORE_DOWN) : 0;

/**
 * Until a ping point counts as down, a miss is retried sooner (5 s, then
 * 10 s); after that every 30 s like a good reading (#942).
 */
const retryAfterMs = (fails: number): number =>
	fails < PING_MISSES_BEFORE_DOWN ? RECHECK_MS * fails : FRESH_MS;

async function measure(target: string) {
	const before = snapshot.get(target);
	const last = lastGood(before);
	const fails = missesOf(before);
	set(target, { fails, last, status: "measuring" });
	const missed = (): PingReading => ({
		at: Date.now(),
		fails: fails + 1,
		last,
		status: "failed",
	});
	try {
		const summary = summarisePing(await probe(target));
		set(
			target,
			summary ? { ...summary, at: Date.now(), status: "ok" } : missed()
		);
	} catch (error) {
		set(
			target,
			error instanceof PingBlockedError
				? { at: Date.now(), status: "blocked" }
				: missed()
		);
	}
	saveCache();
}

function pump() {
	while (active < MAX_ACTIVE && queue.length > 0) {
		const target = queue.shift();
		if (!target) {
			break;
		}
		active += 1;
		measure(target).finally(() => {
			active -= 1;
			pump();
		});
	}
}

function request(target: string, force = false) {
	const r = snapshot.get(target);
	if (r?.status === "measuring" || queue.includes(target)) {
		return;
	}
	const age = r ? Date.now() - r.at : Number.POSITIVE_INFINITY;
	const wait = r?.status === "failed" ? retryAfterMs(missesOf(r)) : FRESH_MS;
	if (!force && age < wait) {
		return;
	}
	queue.push(target);
	pump();
}

function subscribe(fn: () => void) {
	listeners.add(fn);
	return () => {
		listeners.delete(fn);
	};
}

const getSnapshot = () => snapshot;
const getServerSnapshot = () => EMPTY;

/**
 * Live ping from this browser to each target (see `probe.ts`). Targets shared
 * by several servers are measured once. Measuring pauses while the tab is in
 * the background. `fixed` replaces measuring with given readings (previews).
 */
export function usePings(
	targets: readonly string[],
	fixed?: Readonly<Record<string, PingReading>>
): { readings: PingReadings; retest: () => void } {
	const live = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
	const key = [...new Set(targets)].sort().join("\n");

	useEffect(() => {
		if (fixed || !key) {
			return;
		}
		loadCache();
		const list = key.split("\n");
		const run = () => {
			if (document.visibilityState === "visible") {
				for (const target of list) {
					request(target);
				}
			}
		};
		run();
		const id = window.setInterval(run, RECHECK_MS);
		document.addEventListener("visibilitychange", run);
		return () => {
			window.clearInterval(id);
			document.removeEventListener("visibilitychange", run);
		};
	}, [key, fixed]);

	const retest = useCallback(() => {
		if (fixed) {
			return;
		}
		for (const target of key ? key.split("\n") : []) {
			request(target, true);
		}
	}, [key, fixed]);

	const readings = useMemo<PingReadings>(
		() => (fixed ? new Map(Object.entries(fixed)) : live),
		[fixed, live]
	);
	return { readings, retest };
}
