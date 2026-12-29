/** What Next writes into every history entry; Back needs both. */
const NEXT_KEYS = ["__NA", "__PRIVATE_NEXTJS_INTERNALS_TREE"] as const;

type Entry = Record<string, unknown> | null | undefined;

/** `data` for a history entry, with Next's own part of the entry on screen. */
function withNextPart(data: Entry, current: Entry): Entry {
	if (!current?.__NA || data?.__NA) {
		return data;
	}
	const kept: Record<string, unknown> = { ...data };
	for (const key of NEXT_KEYS) {
		kept[key] = current[key];
	}
	return kept;
}

/**
 * Keeps Next's part of a history entry when a page rewrites its address while
 * it loads. Next does this too, but only once its router has mounted: the
 * effects of the page run before that. An entry without that part is one Next
 * leaves alone on Back: the address changes and the old page stays (#4987).
 */
export function keepNextHistory(
	history: Pick<History, "pushState" | "replaceState" | "state">
) {
	for (const name of ["pushState", "replaceState"] as const) {
		const write = history[name].bind(history);
		history[name] = (data, unused, url) =>
			write(withNextPart(data, history.state), unused, url);
	}
}
