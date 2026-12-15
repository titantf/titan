/**
 * Why the server list is empty, in plain words, and the one way out
 * (bun-tested; dense-list.tsx draws it).
 */

export interface EmptyCase {
	/** The Favourites filter, when it is on. */
	favorites: {
		/** Favourites on the account. */
		saved: number;
		/** Of them, in this list (up or down). */
		here: number;
	} | null;
	/** A filter other than Favourites is on (search, kind, the switches). */
	filtered: boolean;
	/** Servers in this list at all (the region page's, up or down). */
	total: number;
}

export interface EmptyCopy {
	/** clear: every filter off. all: only the Favourites filter off. */
	action: "clear" | "all" | null;
	note: string;
	title: string;
}

function favoritesCopy(
	saved: number,
	here: number,
	filtered: boolean
): EmptyCopy {
	if (saved === 0) {
		return {
			action: "all",
			note: "Press the star on a server to add it. Your favourites show first in the list, here and in Titan Desktop.",
			title: "No favourites yet",
		};
	}
	if (filtered) {
		return {
			action: "clear",
			note: "None of your favourites fits these filters right now. Clear them to see every server.",
			title: "No favourite matches",
		};
	}
	if (here === 0) {
		return {
			action: "all",
			note: "Your favourite servers are on other region pages. The Play page lists every server.",
			title: "No favourites in this list",
		};
	}
	return {
		action: "all",
		note: "Your favourite servers are down right now. They are in the list of servers down below.",
		title: "No favourite is up",
	};
}

export function emptyCopy({
	total,
	filtered,
	favorites,
}: EmptyCase): EmptyCopy {
	if (total === 0) {
		return {
			action: null,
			note: "Titan's game servers show here as soon as they are listed.",
			title: "No servers listed yet",
		};
	}
	if (favorites) {
		return favoritesCopy(favorites.saved, favorites.here, filtered);
	}
	return filtered
		? {
				action: "clear",
				note: "Nothing up fits these filters right now. Clear them to see every server.",
				title: "No server matches",
			}
		: {
				action: null,
				note: "Every server is down right now. The ones below come back after a restart.",
				title: "No server is up",
			};
}
