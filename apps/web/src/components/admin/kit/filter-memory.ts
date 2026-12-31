// Which filters of a staff list are remembered, and under what name (#1623).
// Pure (bun-tested in filter-memory.test.ts).

/** Part of the page, not of a list: neither kept nor a link to one view. */
const PLACES = new Set(["cursor", "page", "tab"]);

/**
 * Searches, and filters for one person, thing or day: they answer today's
 * question, so they are not kept.
 */
const LOOKUPS = new Set([
	"applicant",
	"author",
	"contest",
	"entry",
	"from",
	"host",
	"issue",
	"mq",
	"offer",
	"player",
	"pq",
	"q",
	"reporter",
	"series",
	"sponsor",
	"thread",
	"to",
	"user",
]);

/** A part of an address that is one record's id, not a page. */
const ID = /^(?:\d{5,}|[a-f0-9]{24}|[a-f0-9-]{36})$/i;
const NOT_NAME = /[^a-z0-9]+/g;

/** `voucher-q` and `voucher-page`: one of several lists on a page. */
const isLookup = (key: string) =>
	LOOKUPS.has(key) || key.endsWith("-q") || key.endsWith("-page");

/** The page number an address asks for; 1 when it is not one. */
export function pageNumber(text: string): number {
	const page = Number(text);
	return Number.isSafeInteger(page) && page > 0 ? page : 1;
}

/** One name for every record's page, so one saved view serves them all. */
const pageName = (pathname: string) =>
	pathname
		.split("/")
		.filter(Boolean)
		.map((part) => (ID.test(part) ? "id" : part))
		.join("-");

/**
 * The address with some filters changed. A value equal to the default is left
 * out, and an old page number goes unless the change is to another page.
 */
export function filterHref(
	url: URL,
	patch: Readonly<Record<string, string | undefined>>,
	defaults: Readonly<Record<string, string>>
): string {
	const next = new URLSearchParams(url.search);
	if (!("page" in patch)) {
		next.delete("page");
	}
	for (const [key, value] of Object.entries(patch)) {
		if (value === undefined || value === "" || value === defaults[key]) {
			next.delete(key);
		} else {
			next.set(key, value);
		}
	}
	const qs = next.toString();
	return `${url.pathname}${qs ? `?${qs}` : ""}`;
}

export function memoryOf(
	pathname: string,
	defaults: Readonly<Record<string, string>>
) {
	const keys = Object.keys(defaults).sort();
	const kept = keys.filter((key) => !(PLACES.has(key) || isLookup(key)));
	return {
		choices: Object.fromEntries(kept.map((key) => [key, defaults[key] ?? ""])),
		linkedBy: keys.filter(isLookup),
		// Two lists on one page keep their own.
		name: [pageName(pathname), ...kept]
			.join("-")
			.toLowerCase()
			.replace(NOT_NAME, "-"),
	};
}
