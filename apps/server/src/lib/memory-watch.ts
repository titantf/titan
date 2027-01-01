/**
 * Notes what ran while the memory of this process jumped (#5724): one
 * `memory.jump` event with the jobs, the request routes and the shared reads
 * (services/stats/cache.ts) of those seconds.
 * From outside, a jump cannot be matched to the request or job behind it.
 */
import { logEvent } from "./request-log";

const MB = 1024 * 1024;
/** A rise this large within the window is a jump. */
export const JUMP_BYTES = 150 * MB;
/** How far back a jump may have started. */
export const JUMP_WINDOW_MS = 10_000;
const SAMPLE_MS = 1000;
/** Most lines per kind on one event, the longest work first. */
const MAX_LINES = 15;

type WorkKind = "job" | "read" | "request";

interface Work {
	endedAt?: number;
	kind: WorkKind;
	/** Read when it is needed: a request's route pattern. */
	name: () => string;
	startedAt: number;
}

export interface MemoryJump {
	fromMb: number;
	jobs: string[];
	reads: string[];
	requests: string[];
	seconds: number;
	toMb: number;
}

export function createMemoryWatch({
	now = Date.now,
	onJump,
	rss = () => process.memoryUsage().rss,
}: {
	now?: () => number;
	onJump: (jump: MemoryJump) => void;
	rss?: () => number;
}) {
	const active = new Set<Work>();
	let ended: Work[] = [];
	let samples: { at: number; bytes: number }[] = [];

	/** The work of one kind since `from`, by name: how often, and how long. */
	const lines = (kind: WorkKind, from: number, to: number): string[] => {
		const byName = new Map<string, { ms: number; times: number }>();
		for (const work of [...active, ...ended]) {
			if (work.kind !== kind || (work.endedAt ?? to) < from) {
				continue;
			}
			const name = work.name();
			const sum = byName.get(name) ?? { ms: 0, times: 0 };
			sum.ms += (work.endedAt ?? to) - work.startedAt;
			sum.times += 1;
			byName.set(name, sum);
		}
		return [...byName]
			.sort(([, a], [, b]) => b.ms - a.ms)
			.slice(0, MAX_LINES)
			.map(([name, { ms, times }]) => `${name} x${times}, ${ms} ms`);
	};

	return {
		/** Look at the memory once; called every second. */
		sample(): void {
			const at = now();
			const bytes = rss();
			samples = samples.filter((s) => s.at >= at - JUMP_WINDOW_MS);
			ended = ended.filter((w) => (w.endedAt ?? at) >= at - JUMP_WINDOW_MS);
			// The newest of the lowest samples: the jump began after it.
			let low = { at, bytes };
			for (const s of samples) {
				if (s.bytes <= low.bytes && (s.bytes < low.bytes || s.at > low.at)) {
					low = s;
				}
			}
			samples.push({ at, bytes });
			if (bytes - low.bytes < JUMP_BYTES) {
				return;
			}
			// The next jump is measured from here, so each one is noted once.
			samples = [{ at, bytes }];
			onJump({
				fromMb: Math.round(low.bytes / MB),
				jobs: lines("job", low.at, at),
				reads: lines("read", low.at, at),
				requests: lines("request", low.at, at),
				seconds: Math.round((at - low.at) / 1000),
				toMb: Math.round(bytes / MB),
			});
		},
		/** Work that starts now; call the result when it is done. */
		track(kind: WorkKind, name: () => string): () => void {
			const work: Work = { kind, name, startedAt: now() };
			active.add(work);
			return () => {
				if (!active.delete(work)) {
					return;
				}
				// Only the text is kept: `name` may hold on to a whole request.
				const text = name();
				ended.push({
					endedAt: now(),
					kind,
					name: () => text,
					startedAt: work.startedAt,
				});
			};
		},
	};
}

const watch = createMemoryWatch({
	onJump: (jump) =>
		logEvent("info", {
			action: "memory.jump",
			...jump,
			uptimeSeconds: Math.round(process.uptime()),
		}),
});

export const trackWork = watch.track;

// `bun --hot` evaluates this module again: one timer per process.
const registry = globalThis as {
	__hypeMemoryWatch?: ReturnType<typeof setInterval>;
};

export function startMemoryWatch(): void {
	clearInterval(registry.__hypeMemoryWatch);
	registry.__hypeMemoryWatch = setInterval(watch.sample, SAMPLE_MS);
	registry.__hypeMemoryWatch.unref();
}
