// Which of the launcher's settings are new to this player (#2999): what went
// live after they joined (setting-dates.ts) and what they have not seen, here
// or on titan.tf. Signed in the account has the list of what was seen, signed
// out this window's storage; both work as on the website
// (packages/site/src/lib/new-badges).
import { SEEN_BADGE_IDS_PER_CALL } from "@hype/contracts/core";
import {
	fetchWithTimeout,
	MUTATION_TIMEOUT_MS,
	parseApiResponse,
} from "@hype/contracts/http-client";
import {
	IDEMPOTENCY_HEADER,
	newIdempotencyKey,
} from "@hype/contracts/idempotency";
import {
	accountSeen,
	hereSince,
	SEEN_BADGES_PATH,
	type SeenBadgesAnswer,
	showsNewBadge,
	withAccountSeen,
} from "@hype/site/lib/new-badges/account";
import {
	createSeenStore,
	firstVisit,
	SEEN_BADGES_KEY,
	type SeenStore,
} from "@hype/site/lib/new-badges/store";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useSyncExternalStore } from "react";

import { launcherFetch } from "../site/platform";
import { type AbsentSettings, createAbsentSettings } from "./absent-settings";
import { keys } from "./keys";
import { useAccount } from "./queries";
import { newMarksAt, type SettingMark } from "./setting-dates";

const VIEWER_PATH = "/api/core/viewer";
const FRESH_MS = 60_000;
/** Settings are read one after another: the menus change once for them. */
const TOGETHER_MS = 300;
/** And they are saved together. */
const SAVE_MS = 4000;
/** By now a page of settings shows all its rows. */
const ROWS_MS = 8000;

function windowStorage(): Storage | null {
	try {
		return window.localStorage;
	} catch {
		// Storage is blocked: the list holds until the window closes.
		return null;
	}
}

let store: SeenStore | null = null;

/** What was seen in this launcher, kept in step across its windows. */
function seenStore(): SeenStore {
	if (!store) {
		const created = createSeenStore(windowStorage());
		window.addEventListener("storage", (event) => {
			if (event.key === SEEN_BADGES_KEY || event.key === null) {
				created.reload();
			}
		});
		store = created;
	}
	return store;
}

let absent: AbsentSettings | null = null;

/** Which new settings have no row in this launcher. */
function absentSettings(): AbsentSettings {
	absent ??= createAbsentSettings(windowStorage());
	return absent;
}

let read: string[] = [];

/** Marks a setting as seen, together with the others read in this moment. */
export function markSeenSoon(id: string) {
	if (read.length === 0) {
		window.setTimeout(() => {
			const ids = read;
			read = [];
			seenStore().mark(ids);
		}, TOGETHER_MS);
	}
	read.push(id);
}

const NONE: ReadonlySet<string> = new Set();
let fresh = NONE;
const listeners = new Set<() => void>();

/** One list for every row and menu, worked out once (`useNewSettingsSync`). */
function publish(next: ReadonlySet<string>) {
	if (next.size === fresh.size && [...next].every((id) => fresh.has(id))) {
		return;
	}
	fresh = next;
	for (const listener of listeners) {
		listener();
	}
}

function subscribe(listener: () => void) {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

/** The ids of the marks that show now. */
export const useNewSettings = (): ReadonlySet<string> =>
	useSyncExternalStore(subscribe, () => fresh);

/** `viewer`: titan.tf's own answer, null when signed out. */
function newFor(
	viewer: unknown,
	seen: readonly string[],
	notHere: readonly string[]
): ReadonlySet<string> {
	const now = Date.now();
	const start =
		viewer === null ? firstVisit(windowStorage(), now) : hereSince(viewer);
	if (start === null) {
		return NONE;
	}
	const account = accountSeen(viewer);
	return new Set(
		newMarksAt(start, now).filter(
			(id) =>
				!notHere.includes(id) && showsNewBadge(id, seen.includes(id), account)
		)
	);
}

const readViewer = async () =>
	parseApiResponse<unknown>(await launcherFetch(VIEWER_PATH));

const saveSeen = async (ids: readonly string[]) =>
	parseApiResponse<SeenBadgesAnswer>(
		await fetchWithTimeout(
			launcherFetch,
			SEEN_BADGES_PATH,
			{
				body: JSON.stringify({ ids }),
				headers: { [IDEMPOTENCY_HEADER]: newIdempotencyKey() },
				method: "PUT",
			},
			MUTATION_TIMEOUT_MS
		)
	);

const subscribeSeen = (listener: () => void) => seenStore().subscribe(listener);
const seenHere = () => seenStore().list();
const subscribeAbsent = (listener: () => void) =>
	absentSettings().subscribe(listener);
const absentHere = () => absentSettings().list();

/**
 * Mount once at the app root: works out what is new, and keeps the account's
 * list of what was seen and this launcher's the same. Nothing is new until
 * titan.tf said who is signed in, or while it can't be reached.
 */
export function useNewSettingsSync() {
	const client = useQueryClient();
	const me = useAccount().data;
	const account = me?.user.id;
	const viewer = useQuery({
		enabled: account !== undefined,
		queryFn: readViewer,
		queryKey: [...keys.viewer, account],
		retry: false,
		staleTime: FRESH_MS,
	}).data;
	const who = me === null ? null : viewer;
	const seen = useSyncExternalStore(subscribeSeen, seenHere);
	const notHere = useSyncExternalStore(subscribeAbsent, absentHere);

	useEffect(() => {
		const tell = () =>
			publish(who === undefined ? NONE : newFor(who, seen, notHere));
		tell();
		// The launcher stays open for days: a mark ends after 30 of them.
		window.addEventListener("focus", tell);
		return () => window.removeEventListener("focus", tell);
	}, [notHere, seen, who]);

	// Back from the website: what was seen there is gone here.
	useEffect(() => {
		const onFocus = () => {
			client
				.refetchQueries({ queryKey: keys.viewer, stale: true, type: "active" })
				.catch(() => undefined);
		};
		window.addEventListener("focus", onFocus);
		return () => window.removeEventListener("focus", onFocus);
	}, [client]);

	const onAccount = account === undefined ? null : accountSeen(viewer);
	// A string, so the lists meet when one changed, not on every answer.
	const accountKey = onAccount ? onAccount.join(" ") : null;
	useEffect(() => {
		if (accountKey === null) {
			return;
		}
		const saved = accountKey ? accountKey.split(" ") : [];
		/** Sent or on their way: no run sends one twice. */
		const sending = new Set<string>();
		const sync = () => {
			// What can still show here: the account has no use for older ids.
			const useful = new Set(newMarksAt(0, Date.now()));
			const missing = seenStore()
				.mergeAccount(saved)
				.filter((id) => useful.has(id) && !sending.has(id))
				.slice(0, SEEN_BADGE_IDS_PER_CALL);
			if (missing.length === 0) {
				return;
			}
			for (const id of missing) {
				sending.add(id);
			}
			saveSeen(missing)
				.then((answer) => {
					// The list has changed, so this runs again for the rest.
					client.setQueryData<unknown>(
						[...keys.viewer, account],
						(old: unknown) => withAccountSeen(old, answer.seenBadges)
					);
				})
				.catch(() => {
					// Still seen in this launcher; the next change sends it again.
					for (const id of missing) {
						sending.delete(id);
					}
				});
		};
		sync();
		let timer: number | undefined;
		const stop = seenStore().subscribe(() => {
			window.clearTimeout(timer);
			timer = window.setTimeout(sync, SAVE_MS);
		});
		return () => {
			window.clearTimeout(timer);
			stop();
		};
	}, [account, accountKey, client]);
}

/**
 * On a page of settings: a row this player does not have (a portable
 * launcher's, a second TF2's) must not keep the way here marked. Once the page
 * shows its other rows, the missing ones are left out (absent-settings.ts);
 * the ones left out before are looked for again.
 */
export function useAbsentRows(marks: readonly SettingMark[]) {
	const now = useNewSettings();
	const notHere = useSyncExternalStore(subscribeAbsent, absentHere);
	const waits = marks.some(({ id }) => now.has(id) || notHere.includes(id));
	useEffect(() => {
		if (!waits) {
			return;
		}
		const timer = window.setTimeout(() => {
			const missing = marks.filter(
				({ anchor }) => document.getElementById(anchor) === null
			);
			if (missing.length < marks.length) {
				absentSettings().update(
					marks.map(({ id }) => id),
					missing.map(({ id }) => id)
				);
			}
		}, ROWS_MS);
		return () => window.clearTimeout(timer);
	}, [marks, waits]);
}
