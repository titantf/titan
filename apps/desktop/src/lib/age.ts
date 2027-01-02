// The "16 or older" question of titan.tf (components/age-question.tsx). It
// can be put off: playing and downloads need no account.
import { useSyncExternalStore } from "react";

import type { Account } from "./types";

/** Signed in, but titan.tf refuses everything until the question is answered. */
export const needsAge = (me: Account | null | undefined): boolean =>
	me?.age?.bracket === null;

/** The account right after the answer, until it is read again. */
export const answeredAge = (
	me: Account | null | undefined,
	signedOut: boolean
): Account | null | undefined =>
	signedOut ? null : me && { ...me, age: { bracket: "16plus" } };

let putOff = false;
const listeners = new Set<() => void>();

const subscribe = (notify: () => void) => {
	listeners.add(notify);
	return () => listeners.delete(notify);
};

/** True after the question was closed, until something needs the answer. */
export const useAgePutOff = () => useSyncExternalStore(subscribe, () => putOff);

export function putOffAge(next: boolean) {
	putOff = next;
	for (const notify of listeners) {
		notify();
	}
}
