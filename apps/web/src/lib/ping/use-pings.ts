"use client";

import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";
import type { PingSummary } from "./grade";
import { summarisePing } from "./grade";
import { probe } from "./probe";

export type PingReading =
	| (PingSummary & { at: number; status: "ok" })
	/** `last` is the reading before this one, shown until the new one lands. */
	| { last?: PingSummary & { at: number }; status: "measuring" }
	| { at: number; status: "failed" };

export type PingReadings = ReadonlyMap<string, PingReading>;

/** A reading is trusted this long; then the next check measures again. */
const FRESH_MS = 60_000;
const RECHECK_MS = 15_000;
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

async function measure(target: string) {
	const before = snapshot.get(target);
	set(target, {
		last: before?.status === "ok" ? before : undefined,
		status: "measuring",
	});
	try {
		const summary = summarisePing(await probe(target));
		set(
			target,
			summary
				? { ...summary, at: Date.now(), status: "ok" }
				: { at: Date.now(), status: "failed" }
		);
	} catch {
		set(target, { at: Date.now(), status: "failed" });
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
		measure(target).finally(release);
	}
}

function release() {
	active -= 1;
	pump();
}

function request(target: string, force = false) {
	const r = snapshot.get(target);
	if (r?.status === "measuring" || queue.includes(target)) {
		return;
	}
	const age = r ? Date.now() - r.at : Number.POSITIVE_INFINITY;
	if (!force && age < FRESH_MS) {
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
