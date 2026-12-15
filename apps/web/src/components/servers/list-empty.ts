/**
 * Why the server list is empty, in plain words, and the one way out
 * (bun-tested; dense-list.tsx draws it).
 */
import { countLabel } from "@/lib/format";

import type { NoServer } from "./lobby/lobby-model";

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
	/** What is true for this page when nothing is up (lobby-model `noServer`). */
	none: NoServer;
	/** Servers in this list at all (the region page's, up or down). */
	total: number;
}

export interface EmptyCopy {
	/** clear: every filter off. all: only the Favourites filter off. */
	action: "clear" | "all" | null;
	note: string;
	title: string;
}

/** The status check stopped: say so, never that a server is down. */
function unknownCopy(line: string, action: EmptyCopy["action"]): EmptyCopy {
	return {
		action,
		note: "Our check of the game servers has stopped, so the ones below may well be up. You can still try to join.",
		title: line,
	};
}

function favoritesCopy(
	{ saved, here }: { here: number; saved: number },
	filtered: boolean,
	none: NoServer
): EmptyCopy {
	if (saved === 0) {
		return {
			action: "all",
			note: "Press the star on a server to add it. Your favourites show first in the list, here and in Titan Desktop.",
			title: "No favourites yet",
		};
	}
	if (here === 0) {
		return {
			action: "all",
			note: "Your favourite servers are on other region pages. The Play page lists every server.",
			title: "No favourites in this list",
		};
	}
	if (!none.statusKnown) {
		return unknownCopy(none.line, filtered ? "clear" : "all");
	}
	if (filtered) {
		return {
			action: "clear",
			note: "None of your favourites fits these filters right now. Clear them to see every server.",
			title: "No favourite matches",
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
	none,
}: EmptyCase): EmptyCopy {
	if (total === 0 && none.elsewhere === 0) {
		return {
			action: null,
			note: "Titan's game servers show here as soon as they are listed.",
			title: "No servers listed yet",
		};
	}
	if (favorites) {
		return favoritesCopy(favorites, filtered, none);
	}
	if (!none.statusKnown) {
		return unknownCopy(none.line, filtered ? "clear" : null);
	}
	if (filtered && total > 0) {
		return {
			action: "clear",
			note: "Nothing up fits these filters right now. Clear them to see every server.",
			title: "No server matches",
		};
	}
	if (none.elsewhere > 0) {
		return {
			action: null,
			note: `Elsewhere ${countLabel(none.elsewhere, "server")} ${none.elsewhere === 1 ? "is" : "are"} up.`,
			title: none.line,
		};
	}
	return {
		action: null,
		note: "Every server is down right now. The ones below come back after a restart.",
		title: "No server is up",
	};
}
