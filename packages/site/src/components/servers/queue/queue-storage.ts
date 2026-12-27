/**
 * What this browser remembers of the server queue (#510) and of "Challenge now"
 * (#1894): that the player is in it, so any page asks for it after a refresh, and the match it opened the
 * game for, so a refresh or a second tab does not open it again.
 */
import type { ServerQueueState } from "@hype/contracts/server-queue";

import { isQueued } from "./queue-model";

const QUEUED = "titan.queue.on";
const CHALLENGED = "titan.challenge.on";
const OPENED = "titan.queue.opened";

/** Private windows may refuse storage: then only the open page knows. */
function read(key: string): string | null {
	try {
		return localStorage.getItem(key);
	} catch {
		return null;
	}
}

function write(key: string, value: string | null): void {
	try {
		if (value === null) {
			localStorage.removeItem(key);
		} else {
			localStorage.setItem(key, value);
		}
	} catch {
		// Nothing to remember it in.
	}
}

export const wasQueued = (): boolean => read(QUEUED) !== null;

export const rememberQueue = (state: ServerQueueState): void =>
	write(QUEUED, isQueued(state) ? "1" : null);

export const wasChallenging = (): boolean => read(CHALLENGED) !== null;

export const rememberChallenge = (on: boolean): void =>
	write(CHALLENGED, on ? "1" : null);

export const wasOpened = (matchId: string): boolean => read(OPENED) === matchId;

export const rememberOpened = (matchId: string): void => write(OPENED, matchId);
