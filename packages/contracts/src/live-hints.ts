/**
 * From live hints to cache refreshes, for clients with their own topic table
 * (native, desktop). Each client says, for every topic of the contract, what
 * a hint makes stale, or `null` when it shows nothing of that topic; the
 * dispatcher applies hints, at most once per `minGapMs` for chatty topics
 * (a burst of server heartbeats becomes one refetch). Platform-free.
 */
import type { LiveHint, LiveTopic } from "./live";
import { LIVE_TOPICS } from "./live";
import type { LiveTimers } from "./live-connection";
import { systemTimers } from "./live-connection";

export interface LiveTopicEntry<T> {
	/**
	 * Hints of this topic are applied at most once per this many ms (the
	 * rest are merged into one trailing run). 0 or absent: at once.
	 */
	minGapMs?: number;
	/** What a hint makes stale; `id` is the record, undefined for the whole topic. */
	targets: (id: string | undefined) => T[];
}

/** One entry per contract topic: a new topic fails the type check until the client decides. */
export type LiveTopicTable<T> = Record<LiveTopic, LiveTopicEntry<T> | null>;

export interface HintDispatcherOptions<T> {
	/** Refresh these targets (already de-duplicated). */
	apply: (targets: T[]) => void;
	now?: () => number;
	table: LiveTopicTable<T>;
	/** Identity of a target, for de-duplication. */
	targetKey: (target: T) => string;
	timers?: LiveTimers;
}

export interface HintDispatcher {
	/** Everything live is stale (stream resynced): apply every topic's whole-topic targets now. */
	all: () => void;
	/** Drop pending trailing runs. */
	dispose: () => void;
	hints: (list: LiveHint[]) => void;
}

/** Record ids per topic; `null` means the whole topic. */
type Pending = Map<LiveTopic, Set<string> | null>;

function merge(pending: Pending, topic: LiveTopic, id: string | undefined) {
	const current = pending.get(topic);
	if (current === null) {
		return;
	}
	if (id === undefined) {
		pending.set(topic, null);
		return;
	}
	if (current) {
		current.add(id);
	} else {
		pending.set(topic, new Set([id]));
	}
}

/** Every target of a topic for the given ids (`null`: whole topic). */
function targetsOf<T>(entry: LiveTopicEntry<T>, ids: Set<string> | null): T[] {
	if (ids === null) {
		return entry.targets(undefined);
	}
	return [...ids].flatMap((id) => entry.targets(id));
}

export function createHintDispatcher<T>(
	options: HintDispatcherOptions<T>
): HintDispatcher {
	const { table } = options;
	const now = options.now ?? Date.now;
	const timers = options.timers ?? systemTimers;
	const lastRun = new Map<LiveTopic, number>();
	const waiting: Pending = new Map();
	const timerOf = new Map<LiveTopic, unknown>();

	const applyUnique = (targets: T[]) => {
		const seen = new Set<string>();
		const unique: T[] = [];
		for (const target of targets) {
			const key = options.targetKey(target);
			if (!seen.has(key)) {
				seen.add(key);
				unique.push(target);
			}
		}
		if (unique.length > 0) {
			options.apply(unique);
		}
	};

	const runWaiting = (topic: LiveTopic) => {
		timerOf.delete(topic);
		const entry = table[topic];
		const ids = waiting.get(topic);
		waiting.delete(topic);
		if (!entry || ids === undefined) {
			return;
		}
		lastRun.set(topic, now());
		applyUnique(targetsOf(entry, ids));
	};

	const cancelWaiting = () => {
		for (const handle of timerOf.values()) {
			timers.clear(handle);
		}
		timerOf.clear();
		waiting.clear();
	};

	/** One hint: due now into `fresh`, else into the waiting set (with its timer). */
	const sortHint = (hint: LiveHint, fresh: Pending) => {
		const entry = table[hint.topic];
		if (!entry) {
			return;
		}
		const gap = entry.minGapMs ?? 0;
		const last = lastRun.get(hint.topic);
		const due =
			gap <= 0 ||
			(!timerOf.has(hint.topic) && (last === undefined || now() - last >= gap));
		merge(due ? fresh : waiting, hint.topic, hint.id);
		if (!(due || timerOf.has(hint.topic))) {
			const wait = gap - (now() - (last ?? 0));
			timerOf.set(
				hint.topic,
				timers.set(() => runWaiting(hint.topic), wait)
			);
		}
	};

	return {
		all() {
			cancelWaiting();
			const at = now();
			const targets: T[] = [];
			for (const topic of LIVE_TOPICS) {
				const entry = table[topic];
				if (entry) {
					lastRun.set(topic, at);
					targets.push(...entry.targets(undefined));
				}
			}
			applyUnique(targets);
		},
		dispose: cancelWaiting,
		hints(list) {
			const fresh: Pending = new Map();
			for (const hint of list) {
				sortHint(hint, fresh);
			}
			const targets: T[] = [];
			for (const [topic, ids] of fresh) {
				const entry = table[topic];
				if (entry) {
					lastRun.set(topic, now());
					targets.push(...targetsOf(entry, ids));
				}
			}
			applyUnique(targets);
		},
	};
}
