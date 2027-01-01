// The fresh copy of Titan content after the old Titan 2 DLC was moved away
// (components/legacy-dlc.tsx). Which packs still have to come is kept until
// each has ended, so a closed launcher or a window that went to the tray goes
// on with those only (#5649). The launcher's queue downloads them.
import { useSyncExternalStore } from "react";

import { freshPacks } from "./fresh-packs";
import type { QueueOutcome } from "./install-queue";
import type { PackView } from "./types";

const STORAGE_KEY = "titan.legacy-dlc.fresh";
/** What launchers up to 0.2.67 kept for "all". */
const ALL = "1";

/** Every pack it needs, the keys that are left, or nothing to do. */
type Left = "all" | readonly string[] | null;

export interface FreshCopy {
	/** The queue has them. */
	asked: boolean;
	/** Came down since the launcher's window opened. */
	done: readonly string[];
	/** Of `left`: tried again when the window opens next. */
	failed: readonly string[];
	left: Left;
	/** When the old DLC was moved away, in seconds. */
	since: number | null;
}

export type FreshPhase = "done" | "failed" | "idle" | "running" | "stopped";

export const NO_COPY: FreshCopy = {
	asked: false,
	done: [],
	failed: [],
	left: null,
	since: null,
};

type Kept = Pick<FreshCopy, "left" | "since">;

const NOTHING: Kept = { left: null, since: null };

function leftOf(kept: unknown): Left {
	if (kept === "all") {
		return "all";
	}
	const left = Array.isArray(kept)
		? kept.filter((key) => typeof key === "string")
		: [];
	return left.length > 0 ? left : null;
}

/** What the window before kept; launchers up to 0.2.67 had no `since`. */
export function parseKept(text: string | null): Kept {
	if (!text) {
		return NOTHING;
	}
	if (text === ALL) {
		return { left: "all", since: null };
	}
	try {
		const kept = JSON.parse(text);
		const left = leftOf(Array.isArray(kept) ? kept : kept?.left);
		const since = typeof kept?.since === "number" ? kept.since : null;
		return left === null ? NOTHING : { left, since };
	} catch {
		return NOTHING;
	}
}

export const keptText = ({ left, since }: Kept): string | null =>
	left?.length ? JSON.stringify({ left, since }) : null;

/** The old DLC was moved away, at `since`. */
export const wanted = (now: FreshCopy, since: number): FreshCopy => ({
	...now,
	asked: false,
	failed: [],
	left: "all",
	since,
});

/**
 * Came down after the old DLC was gone. The window may have been closed then,
 * and the launcher since, so nobody took the pack off the list.
 */
const isFresh = (pack: PackView, since: number | null) =>
	since !== null &&
	pack.status === "installed" &&
	(pack.local?.installedAt ?? 0) >= since;

/** Asks for the packs that are left; one that came down already is fine. */
export function asked(now: FreshCopy, packs: readonly PackView[]): FreshCopy {
	const left = freshPacks(packs)
		.filter((pack) => !isFresh(pack, now.since))
		.map((pack) => pack.key)
		.filter((key) => now.left === "all" || now.left?.includes(key))
		.filter((key) => !now.done.includes(key));
	return {
		...now,
		asked: true,
		failed: [],
		left: left.length > 0 ? left : null,
	};
}

/** Without these packs; all of them without `keys`. */
export function without(now: FreshCopy, keys?: readonly string[]): FreshCopy {
	if (!Array.isArray(now.left)) {
		return now;
	}
	const left = keys ? now.left.filter((key) => !keys.includes(key)) : [];
	return { ...now, left: left.length > 0 ? left : null };
}

/** How a pack of the copy ended. */
export function ended(
	now: FreshCopy,
	{ code, key, ok }: Pick<QueueOutcome, "code" | "key" | "ok">
): FreshCopy {
	if (ok) {
		return { ...without(now, [key]), done: [...now.done, key] };
	}
	return code === "CANCELLED"
		? without(now, [key])
		: { ...now, failed: [...now.failed, key] };
}

export function phaseOf({
	asked: on,
	done,
	failed,
	left,
}: FreshCopy): FreshPhase {
	if (left === null) {
		return done.length > 0 ? "done" : "stopped";
	}
	if (left === "all" || !on) {
		return "idle";
	}
	return left.every((key) => failed.includes(key)) ? "failed" : "running";
}

function keptBefore(): Kept {
	try {
		return parseKept(localStorage.getItem(STORAGE_KEY));
	} catch {
		return NOTHING;
	}
}

let copy: FreshCopy = { ...NO_COPY, ...keptBefore() };
const watchers = new Set<() => void>();

function setCopy(next: FreshCopy) {
	copy = next;
	try {
		const text = keptText(next);
		if (text === null) {
			localStorage.removeItem(STORAGE_KEY);
		} else {
			localStorage.setItem(STORAGE_KEY, text);
		}
	} catch {
		// No storage: what is left when the launcher closes stays as it is.
	}
	for (const notify of watchers) {
		notify();
	}
}

const subscribe = (notify: () => void) => {
	watchers.add(notify);
	return () => {
		watchers.delete(notify);
	};
};

export const useFreshCopy = () => useSyncExternalStore(subscribe, () => copy);

export const wantFreshCopy = () =>
	setCopy(wanted(copy, Math.floor(Date.now() / 1000)));

/** The packs to queue. */
export function askFreshCopy(packs: readonly PackView[]): string[] {
	setCopy(asked(copy, packs));
	return Array.isArray(copy.left) ? [...copy.left] : [];
}

export const forgetFresh = (keys?: readonly string[]) =>
	setCopy(without(copy, keys));

/** Nothing more comes down; returns what was still to come. */
export function stopFreshCopy(): string[] {
	const left = Array.isArray(copy.left) ? [...copy.left] : [];
	setCopy({ ...copy, left: null });
	return left;
}

export const freshEnded = (outcome: QueueOutcome) =>
	setCopy(ended(copy, outcome));
