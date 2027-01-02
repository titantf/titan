// One visit to a list of the feed (#6991): what the reader has read in it, and
// what was kept of the visits before. No React.
//
// A visit goes on until the reader has been away for half an hour. Where they
// left off is the place as it was when the visit began, so the line and the
// button do not move while they read. The place they leave moves only after a
// few posts: a look at the top of the list is no reading.
import {
	cleanFeedPlaces,
	FEED_PLACES_PATH,
	type FeedPlace,
	type FeedPlaceScope,
	type FeedPlaces,
} from "@hype/contracts/feed-places";
import { api } from "@/lib/api-client";
import { serverAhead } from "@/lib/server-clock";

/** Away for this long: the next look at the feed is a new visit. */
export const AWAY_MS = 30 * 60_000;
/** Posts to read before the place moves. */
export const READS_MIN = 3;
/** The place is sent at most this often, and when the reader leaves. */
const SEND_MS = 5000;

/** Signed out: the places. Signed in: one that could not be sent yet. */
const PLACES = "titan:feed-places";
const VISITS = "titan:feed-visits";

export interface Visit {
	/** The place as the visit began. */
	base: FeedPlace | null;
	/** The button was used or put away. */
	done: boolean;
	/** When the list was last on the screen. */
	last: number;
	newest: string | null;
	/** The oldest and the newest row that was read. */
	oldest: string | null;
	/** The first rows that were read, as their times. */
	read: string[];
	/** The reader's id; "" signed out. */
	who: string;
}

export const newVisit = (
	who: string,
	base: FeedPlace | null,
	now: number
): Visit => ({
	base,
	done: false,
	last: now,
	newest: null,
	oldest: null,
	read: [],
	who,
});

/** Does the visit this browser remembers still go on? */
export const goesOn = (
	visit: Visit | null | undefined,
	who: string,
	now: number
): visit is Visit => visit?.who === who && now - visit.last < AWAY_MS;

/** The visit after the row of this time was read. */
export const withRead = (visit: Visit, at: string, now: number): Visit => ({
	...visit,
	last: now,
	newest: visit.newest && visit.newest > at ? visit.newest : at,
	oldest: visit.oldest && visit.oldest < at ? visit.oldest : at,
	read:
		visit.read.length >= READS_MIN || visit.read.includes(at)
			? visit.read
			: [...visit.read, at],
});

/** The place this visit leaves; null while too little was read. */
export function placeLeft(visit: Visit, savedAt: string): FeedPlace | null {
	const { base, newest, oldest, read } = visit;
	if (!(newest && oldest) || read.length < READS_MIN) {
		return null;
	}
	const seen = base && base.seen > newest ? base.seen : newest;
	return { savedAt, seen, stop: oldest };
}

function stored<T>(key: string): T | null {
	try {
		return JSON.parse(window.localStorage.getItem(key) ?? "null") as T | null;
	} catch {
		return null;
	}
}

function store(key: string, value: unknown) {
	try {
		window.localStorage.setItem(key, JSON.stringify(value));
	} catch {
		// Storage is blocked or full: nothing is kept in this browser.
	}
}

const storedPlaces = () => cleanFeedPlaces(stored(PLACES), Date.now());
const storePlace = (scope: FeedPlaceScope, place: FeedPlace) =>
	store(PLACES, { ...storedPlaces(), [scope]: place });

/**
 * The reader's places. Signed in they are the account's; what this browser
 * still has (read before signing in, or not sent) goes there first, once.
 */
async function loadPlaces(who: string): Promise<FeedPlaces> {
	const here = storedPlaces();
	if (!who) {
		return here;
	}
	if (Object.keys(here).length === 0) {
		return api.get<FeedPlaces>(FEED_PLACES_PATH);
	}
	const places = await api.put<FeedPlaces>(FEED_PLACES_PATH, here);
	store(PLACES, {});
	return places;
}

/** What shows of a visit. */
export type VisitView = Pick<Visit, "base" | "done">;

/**
 * Follows the reader in one list until `close`. `onView` gets where they left
 * off as soon as that is known; when it can't be read, nothing shows and
 * nothing is kept, or an older place on the account would be lost.
 */
export function openVisit(
	scope: FeedPlaceScope,
	who: string,
	onView: (view: VisitView) => void
) {
	let visit: Visit | null = null;
	/** Read before the place was known. */
	let early: string[] = [];
	let opening = 0;
	let unsent = false;
	let timer = 0;

	const keep = (next: Visit) => {
		visit = next;
		store(VISITS, {
			...stored<Partial<Record<FeedPlaceScope, Visit>>>(VISITS),
			[scope]: next,
		});
	};
	const send = (keepalive: boolean) => {
		window.clearTimeout(timer);
		timer = 0;
		const savedAt = new Date(Date.now() + serverAhead()).toISOString();
		const place = visit && unsent ? placeLeft(visit, savedAt) : null;
		if (!place) {
			return;
		}
		unsent = false;
		if (!who) {
			storePlace(scope, place);
			return;
		}
		api
			.put(FEED_PLACES_PATH, { [scope]: place }, { keepalive })
			.catch(() => storePlace(scope, place));
	};
	const read = (at: string) => {
		if (!visit) {
			early.push(at);
			return;
		}
		const before = visit;
		const next = withRead(before, at, Date.now());
		keep(next);
		if (
			next.oldest !== before.oldest ||
			next.newest !== before.newest ||
			next.read !== before.read
		) {
			unsent = true;
			timer ||= window.setTimeout(send, SEND_MS, false);
		}
	};
	const open = async () => {
		opening += 1;
		const turn = opening;
		const now = Date.now();
		let next = stored<Partial<Record<FeedPlaceScope, Visit>>>(VISITS)?.[scope];
		if (!goesOn(next, who, now)) {
			visit = null;
			const places = await loadPlaces(who).catch(() => null);
			if (!places || turn !== opening) {
				return;
			}
			next = newVisit(who, places[scope] ?? null, now);
		}
		keep(next);
		onView(next);
		const waiting = early;
		early = [];
		for (const at of waiting) {
			read(at);
		}
	};
	const leave = () => {
		if (visit) {
			keep({ ...visit, last: Date.now() });
		}
		send(true);
	};
	const onVisible = () => {
		if (document.hidden) {
			leave();
		} else if (!(visit && goesOn(visit, who, Date.now()))) {
			open();
		}
	};

	document.addEventListener("visibilitychange", onVisible);
	window.addEventListener("pagehide", leave);
	open();
	return {
		close: () => {
			leave();
			opening += 1;
			document.removeEventListener("visibilitychange", onVisible);
			window.removeEventListener("pagehide", leave);
		},
		/** The button goes, until the next visit. */
		finish: () => {
			if (visit && !visit.done) {
				const next = { ...visit, done: true };
				keep(next);
				onView(next);
			}
		},
		read,
	};
}
