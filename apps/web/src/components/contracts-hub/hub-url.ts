// The hub's filter lives in the URL (`/contracts?kind=job&show=ready`), so a
// filtered view can be shared and survives a reload. Unknown values fall
// back to the default view.
import type { HubFilter, KindFilter, ShowFilter } from "./types";

const KINDS: readonly KindFilter[] = [
	"all",
	"job",
	"side",
	"class",
	"quest",
	"challenge",
];
const SHOWS: readonly ShowFilter[] = ["open", "ready", "done"];

export const DEFAULT_FILTER: HubFilter = { kind: "all", show: "open" };

const pick = <T extends string>(
	value: string | string[] | null | undefined,
	allowed: readonly T[],
	fallback: T
): T => {
	const one = Array.isArray(value) ? value[0] : value;
	return allowed.find((a) => a === one) ?? fallback;
};

export function filterFromParams(params: {
	kind?: string | string[] | null;
	show?: string | string[] | null;
}): HubFilter {
	return {
		kind: pick(params.kind, KINDS, DEFAULT_FILTER.kind),
		show: pick(params.show, SHOWS, DEFAULT_FILTER.show),
	};
}

/** The page URL of a filter; the default view is the bare `/contracts`. */
export function filterHref(filter: HubFilter): string {
	const query = new URLSearchParams();
	if (filter.kind !== DEFAULT_FILTER.kind) {
		query.set("kind", filter.kind);
	}
	if (filter.show !== DEFAULT_FILTER.show) {
		query.set("show", filter.show);
	}
	const qs = query.toString();
	return qs ? `/contracts?${qs}` : "/contracts";
}
