// Push decisions that do not need the device. Platform-free (bun-tested).
import { keys } from "./query-keys";

/** OS permission as the app models it (see lib/push.ts). */
export type PushPermissionState =
	| "granted"
	| "denied"
	| "undetermined"
	| "unsupported";

/**
 * Register this device's token with the API? Only with OS permission, and
 * not after the user removed this phone from their devices (`optedOut`) —
 * unless they turn push back on here (`force`).
 */
export function shouldRegisterPush(input: {
	force?: boolean;
	optedOut: boolean;
	permission: PushPermissionState;
}): boolean {
	return input.permission === "granted" && (input.force || !input.optedOut);
}

/**
 * Permission just became granted (from the Settings app, the reminder
 * prompt…): the token must be registered now, not on the next cold start.
 */
export const becameGranted = (
	previous: PushPermissionState | null,
	next: PushPermissionState
): boolean => next === "granted" && previous !== "granted";

/**
 * Notifications opened from a push before the session was ready (cold start
 * from a tap): remembered and marked read once a user is signed in.
 */
export function createPendingReads() {
	const ids = new Set<string>();
	return {
		add: (id: string) => {
			ids.add(id);
		},
		/** Send every queued id once; failed ids are queued again. */
		async flush(send: (ids: string[]) => Promise<void>): Promise<number> {
			if (ids.size === 0) {
				return 0;
			}
			const batch = [...ids];
			ids.clear();
			try {
				await send(batch);
				return batch.length;
			} catch (error) {
				for (const id of batch) {
					ids.add(id);
				}
				throw error;
			}
		},
		get size() {
			return ids.size;
		},
	};
}

/**
 * Reads a push received while the app is open makes stale: the inbox and the
 * unread count always, trades or events for their pushes
 * (native-push-foreground-stale).
 */
export function keysForPush(data: unknown): (readonly unknown[])[] {
	const type =
		data && typeof data === "object" && "type" in data
			? String((data as { type?: unknown }).type ?? "")
			: "";
	const out: (readonly unknown[])[] = [keys.notifications(), keys.me()];
	if (type.startsWith("trade.")) {
		out.push(keys.tradesAll(), keys.tradeCounts());
	}
	if (type.startsWith("event.")) {
		out.push(keys.events());
	}
	return out;
}

/** App icon badge for the unread count (0 clears it). */
export const badgeCount = (unread: number | null | undefined): number =>
	Number.isFinite(unread) ? Math.max(0, Math.floor(unread as number)) : 0;

/** Storage key: the post-sign-in push prompt was shown on this device. */
export const SOFT_ASK_KEY = "hype.push.soft-asked";

/**
 * Offer push once after sign-in, while the OS would still show its prompt —
 * never again after the user answered (here or in the OS dialog).
 */
export const shouldSoftAsk = (input: {
	asked: boolean;
	permission: PushPermissionState;
}): boolean => input.permission === "undetermined" && !input.asked;

/** Why a local event reminder could not be scheduled. */
export type ReminderFailure = "denied" | "too-late" | "unsupported";

export function reminderFailureCopy(reason: ReminderFailure): {
	/** "settings": offer to open the app's OS settings. */
	action: "settings" | null;
	label: string;
} {
	switch (reason) {
		case "denied":
			return {
				action: "settings",
				label: "Notifications are off for titan.tf. Turn them on in Settings.",
			};
		case "too-late":
			return {
				action: null,
				label: "Too late for a reminder: the event starts in a few minutes.",
			};
		default:
			return {
				action: null,
				label: "Reminders need the titan.tf app on a phone.",
			};
	}
}
