// Batching of the rev watcher's change-stream events (ARCHITECTURE.md §7.2):
// changes are applied in batches (REV_BATCH_MAX / REV_BATCH_WINDOW_MS) and the
// resume token is saved once per batch, so a burst of writes no longer queues
// one lookup + bump + checkpoint per change behind a single promise chain. A
// batch that fails is tried again in place (titantf/titan#4038): the next one
// would move the resume token past it.
import { reopenDelayMs } from "../../../lib/change-stream";
import { applyChanges, type ChangeEvent, txnKeyOf } from "./rev-changes";
import { saveRevCursor } from "./rev-cursor";
import { revFromTimestamp } from "./revs";

/** Changes are applied in batches: at most this many per batch… */
const REV_BATCH_MAX = 500;
/** …collected for at most this long after the first one arrives. */
const REV_BATCH_WINDOW_MS = 100;
/** A failed batch is tried again this often (1 s, 2 s, 4 s … 30 s: a minute). */
const REV_BATCH_RETRIES = 6;
const REV_RETRY_MAX_MS = 30_000;

export interface RevBatcherOptions {
	apply?: (batch: ChangeEvent[]) => Promise<unknown>;
	retries?: number;
	retryInitialMs?: number;
	save?: (resumeToken: unknown) => Promise<unknown>;
}

export interface RevBatcher {
	/**
	 * The last call, after the stream closed: apply what is buffered now and
	 * wait for it. What fails stays behind the saved token, so the next start
	 * reads it again.
	 */
	flush: () => Promise<void>;
	/** Backlog of the buffer and the rev of the newest applied change. */
	lag: () => { lagMs: number; lastRev: string | null; pending: number };
	/** Buffer one change; a full batch is applied at once, else after the window. */
	push: (change: ChangeEvent) => void;
}

export function createRevBatcher(
	log: (msg: string, err?: unknown) => void,
	{
		apply = applyChanges,
		retries = REV_BATCH_RETRIES,
		retryInitialMs = 1000,
		save = saveRevCursor,
	}: RevBatcherOptions = {}
): RevBatcher {
	const buffer: { at: number; change: ChangeEvent }[] = [];
	let timer: ReturnType<typeof setTimeout> | null = null;
	let running: Promise<void> = Promise.resolve();
	let draining = false;
	let lastRev: string | null = null;
	let stopping = false;
	let wake: (() => void) | null = null;

	const wait = (ms: number) =>
		new Promise<void>((resolve) => {
			const waiting = setTimeout(resolve, ms);
			wake = () => {
				clearTimeout(waiting);
				resolve();
			};
		});

	/** False: it failed while the server stops, and nothing after it may run. */
	const applyBatch = async (
		batch: ChangeEvent[],
		failures = 0
	): Promise<boolean> => {
		try {
			await apply(batch);
			const last = batch.at(-1);
			const rev = revFromTimestamp(last?.clusterTime);
			if (rev && (!lastRev || rev > lastRev)) {
				lastRev = rev;
			}
			await save(last?._id);
			return true;
		} catch (err) {
			log("[game-revs] change batch failed", err);
		}
		if (stopping) {
			return false;
		}
		if (failures >= retries) {
			log(`[game-revs] gave up on ${batch.length} change(s)`);
			return true;
		}
		await wait(reopenDelayMs(failures, retryInitialMs, REV_RETRY_MAX_MS));
		return await applyBatch(batch, failures + 1);
	};

	const drain = async () => {
		draining = true;
		try {
			while (buffer.length) {
				// Never split one transaction over two batches: its GameEvent
				// change (what it announced) must be applied with its writes.
				let end = Math.min(REV_BATCH_MAX, buffer.length);
				const lastTxn = txnKeyOf(buffer[end - 1]?.change ?? { _id: null });
				while (
					lastTxn &&
					end < buffer.length &&
					txnKeyOf(buffer[end]?.change ?? { _id: null }) === lastTxn
				) {
					end += 1;
				}
				const batch = buffer.slice(0, end).map((entry) => entry.change);
				// biome-ignore lint/performance/noAwaitInLoops: batches apply in order (resume token)
				if (!(await applyBatch(batch))) {
					return;
				}
				// Dropped only once applied, so `lag()` counts the batch in flight.
				buffer.splice(0, batch.length);
			}
		} finally {
			draining = false;
		}
	};
	const schedule = (immediate: boolean) => {
		if (draining) {
			return; // the running drain picks the new changes up
		}
		if (timer) {
			if (!immediate) {
				return;
			}
			clearTimeout(timer);
		}
		const start = () => {
			timer = null;
			running = running.then(drain);
		};
		if (immediate) {
			start();
		} else {
			timer = setTimeout(start, REV_BATCH_WINDOW_MS);
			timer.unref?.();
		}
	};

	return {
		flush: async () => {
			stopping = true;
			wake?.();
			if (timer) {
				clearTimeout(timer);
				timer = null;
			}
			running = running.then(drain);
			await running;
		},
		lag: () => ({
			lagMs: buffer[0] ? Date.now() - buffer[0].at : 0,
			lastRev,
			pending: buffer.length,
		}),
		push: (change) => {
			buffer.push({ at: Date.now(), change });
			schedule(buffer.length >= REV_BATCH_MAX);
		},
	};
}
