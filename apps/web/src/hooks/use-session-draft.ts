"use client";

import {
	useCallback,
	useEffect,
	useEffectEvent,
	useMemo,
	useState,
} from "react";

import { readDraft } from "@/lib/form-draft";

/** Saves the draft, or drops it when the form is as it started. */
function store(key: string, text: string | null) {
	try {
		if (text === null) {
			sessionStorage.removeItem(key);
		} else {
			sessionStorage.setItem(key, text);
		}
	} catch {
		// Storage full or blocked: the form still works, only unsaved.
	}
}

function load(key: string): string | null {
	try {
		return sessionStorage.getItem(key);
	} catch {
		return null;
	}
}

/**
 * Keeps what a form holds (`values`) in this tab's session storage, for a form
 * with its own states. `restore` gets everything to show again: once for a
 * saved draft, and when another account takes over the open page. `key` names
 * the account (`draftKey`). It is null while signed out: the draft then stays
 * with the account that was typing. Never pass passwords, codes or payment
 * fields. Returns `clear`, for once the form is sent.
 */
export function useKeptDraft<T extends object>(
	key: string | null,
	values: T,
	restore: (values: T) => void
) {
	const [start] = useState(values);
	const [owner, setOwner] = useState(key);
	if (key !== null && key !== owner) {
		setOwner(key);
	}
	const active = key ?? owner;
	/** The key whose draft was read; before that nothing may go over it. */
	const [restored, setRestored] = useState<string | null>(null);

	const onRead = useEffectEvent((from: string) => {
		const saved = readDraft(load(from), start);
		const other = restored !== null && restored !== from;
		if (saved || other) {
			restore({ ...(other ? start : values), ...saved });
		}
		setRestored(from);
	});
	useEffect(() => {
		if (active !== null) {
			onRead(active);
		}
	}, [active]);

	const text = JSON.stringify(values);
	const startText = useMemo(() => JSON.stringify(start), [start]);
	useEffect(() => {
		if (active !== null && restored === active) {
			store(active, text === startText ? null : text);
		}
	}, [active, restored, startText, text]);

	return useCallback(() => {
		if (active !== null) {
			store(active, null);
		}
	}, [active]);
}

/**
 * Keeps what is typed under the key of the page that shows next, for a form that
 * moves on to another address while the player still types. That page's own
 * `useKeptDraft` picks it up. Null `values`: nothing to hand over.
 */
export function useHandedDraft(key: string | null, values: object | null) {
	const text = values && JSON.stringify(values);
	useEffect(() => {
		if (key !== null) {
			store(key, text);
		}
	}, [key, text]);
}

/**
 * The answers of a form, kept in this tab's session storage so leaving the
 * page and coming back (Back, a refresh, signing in again) keeps them.
 * `initial` fills what the draft lacks; it is read once.
 * `clear` drops the draft once the form is sent.
 */
export function useSessionDraft<T extends object>(
	key: string | null,
	initial: T
) {
	const [values, setValues] = useState(initial);
	const clear = useKeptDraft(key, values, setValues);
	return [values, setValues, clear] as const;
}
