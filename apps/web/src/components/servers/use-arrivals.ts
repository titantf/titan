"use client";

import { useState } from "react";

interface Seen {
	/** Every id shown since the page opened. */
	all: ReadonlySet<string>;
	/** Ids that were not there on the first paint and came since. */
	arrived: ReadonlySet<string>;
	key: string;
}

/**
 * The servers that came up while the page was open, so their cards can slide
 * into their shelf. The first paint has no arrivals: only what is new after
 * it moves. Derived during render (React's "adjust state on prop change"), so
 * a new card is drawn with its arrival from its first frame.
 */
export function useArrivals(ids: readonly string[]): ReadonlySet<string> {
	const key = ids.toSorted().join(",");
	const [seen, setSeen] = useState<Seen>(() => ({
		all: new Set(ids),
		arrived: new Set(),
		key,
	}));
	if (seen.key === key) {
		return seen.arrived;
	}
	const fresh = ids.filter((id) => !seen.all.has(id));
	const next: Seen = {
		all: new Set([...seen.all, ...ids]),
		arrived: new Set([...seen.arrived, ...fresh]),
		key,
	};
	setSeen(next);
	return next.arrived;
}
