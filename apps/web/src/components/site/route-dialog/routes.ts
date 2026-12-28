// The pages that open over the page you are on (#2015). Each one has a page of
// its own in app/(site), for a refresh, a shared link and a new tab, and a twin
// in app/(site)/@modal that shows the same page in the dialog. Small on
// purpose: it is in the code of every page.

/** In this order: a fixed name comes before the `[id]` that would take it. */
export const DIALOG_ROUTES = [
	"/admin/applications/[id]",
	"/admin/bug-reports/[number]",
	"/admin/commerce/orders/[userId]",
	"/admin/servers/maps/requests/[number]",
	"/admin/sponsorships/orders/[number]",
	"/admin/titanium/requests/[number]",
	"/activity/[id]",
	"/arcade/coinflips/[number]",
	"/arcade/giveaways/[id]",
	"/calendar/[id]",
	"/forum/votes/[id]",
	"/item/[serial]",
	"/items/[slug]",
	"/market/auctions/[id]",
	"/market/posts/[id]",
	"/missions/run/[id]",
	"/shop/bundles/[slug]",
	"/workshop/balance/new/[[...pick]]",
	"/workshop/balance/weapon/[list]/[id]",
	"/workshop/balance/[id]/edit",
	"/workshop/balance/[id]",
	"/workshop/contracts/[id]",
	"/workshop/[id]",
] as const;

/** Pages of their own whose address looks like one of those (routes.test.ts). */
export const PAGES_BESIDE = [
	"/arcade/coinflips/fair",
	"/arcade/coinflips/history",
	"/calendar/new",
	"/forum/votes/mine",
	"/forum/votes/new",
	"/market/auctions/bids",
	"/market/auctions/mine",
	"/market/posts/new",
	"/workshop/balance",
	"/workshop/collections",
	"/workshop/contracts",
	"/workshop/contracts/mine",
	"/workshop/contracts/new",
	"/workshop/designer",
	"/workshop/favourites",
	"/workshop/mine",
	"/workshop/new",
];

export type DialogRoute = (typeof DIALOG_ROUTES)[number];

const REST = /\/\[\[\.{3}\w+\]\]/g;
const PARAM = /\[\w+\]/g;

const patternOf = (route: string) =>
	new RegExp(`^${route.replace(REST, "(?:/.+)?").replace(PARAM, "[^/]+")}$`);

const PATTERNS = DIALOG_ROUTES.map(
	(route) => [route, patternOf(route)] as const
);

/** The dialog an address opens in, or null for a page that stays a page. */
export const dialogRouteOf = (pathname: string): DialogRoute | null =>
	PAGES_BESIDE.includes(pathname)
		? null
		: (PATTERNS.find(([, pattern]) => pattern.test(pathname))?.[0] ?? null);

const STAFF = /^\/admin(?:\/|$)/;

/** A page of the staff console, which has its own layout and slot. */
export const isConsolePage = (pathname: string) => STAFF.test(pathname);

/** A page that is a form and nothing else. */
const FORM = /\/(?:new|edit|designer)$|^\/workshop\/balance\/new\//;

/**
 * Whether `to` opens over the page you are on. Not over a form: once it is
 * sent, what it made is the next page, not a dialog over an old draft. And not
 * a page of the site over the staff console.
 * And not over itself: the page behind a dialog loads again as a page.
 */
export const opensOver = (behind: string, to: string): boolean =>
	to !== behind &&
	dialogRouteOf(to) !== null &&
	!FORM.test(behind) &&
	STAFF.test(behind) === STAFF.test(to);

/**
 * Whether Next would open `to` over `behind`, though it is a full page there:
 * its slot goes by the look of the address alone (proxy.ts).
 */
export const needsFullPage = (behind: string, to: string): boolean =>
	PAGES_BESIDE.includes(to) ||
	(dialogRouteOf(to) !== null && !opensOver(behind, to));

const INTERCEPTED = "(.)";

const CONSOLE = "/admin";

/**
 * The address the @modal slot holds a page for, from its segments: "" while it
 * is empty. It keeps that page when you go on to a page it does not know.
 * The console has a slot of its own (`isConsole`), below /admin.
 */
export const slotPath = (
	segments: readonly string[],
	isConsole = false
): string =>
	segments.some((segment) => segment.startsWith(INTERCEPTED))
		? (isConsole ? CONSOLE : "") +
			segments
				.map((segment) =>
					segment.startsWith(INTERCEPTED)
						? segment.slice(INTERCEPTED.length)
						: segment
				)
				.filter((segment) => !segment.startsWith("("))
				.map((segment) => `/${segment}`)
				.join("")
		: "";
