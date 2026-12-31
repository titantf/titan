// The words of an empty request list (#1629). Pure, unit-tested in
// request-text.test.ts.
import type { RequestFilters } from "./use-requests";

/**
 * The words and the way on. The list starts on open requests, so a search that
 * found nothing goes on in the rest, as in the bug reports.
 */
export function emptyRequests(
	{ empty, noun, one }: { empty: string; noun: string; one: string },
	{ q, status }: Pick<RequestFilters, "q" | "status">
): {
	action?: { label: string; patch: { q?: string; status: string } };
	hint: string;
	title: string;
} {
	if (q && status !== "all") {
		return {
			action: { label: "Search every status", patch: { status: "all" } },
			hint: "It may be closed or have another status.",
			title: `No ${one} matches`,
		};
	}
	if (!q && (status === "open" || status === "all")) {
		return {
			hint: empty,
			title: status === "open" ? `No open ${noun}` : `No ${noun} yet`,
		};
	}
	return {
		action: { label: `Show all ${noun}`, patch: { q: "", status: "all" } },
		hint: "Try another word, number or status.",
		title: `No ${one} matches`,
	};
}
