/**
 * The pages of a profile in order (#1637): the one list behind its tabs, their
 * addresses, their titles and the rule for the old `?tab=` links. Activity is
 * the profile itself (`/u/<steamId>`), every other tab the page below it.
 * "comments" is the Guestbook (posts on the profile itself), "replies" the
 * player's replies on other people's posts (#965); Chat is for staff only.
 * The checklist and the pets are pages below Collection
 * (collection-views.ts, #3638).
 */
export const PROFILE_PAGES = [
	{
		about: (name: string) =>
			`Posts, events and matches of ${name} on titan.tf, newest first.`,
		id: "activity",
		title: "Activity",
	},
	{
		about: (name: string) =>
			`The items ${name} owns on titan.tf, with search, sort and filters.`,
		id: "inventory",
		title: "Inventory",
	},
	{
		about: (name: string) =>
			`${name}'s collection book on titan.tf: every set, the checklist and the pets.`,
		id: "collection",
		title: "Collection",
	},
	{
		about: (name: string) =>
			`What ${name} wishes for on titan.tf, and how to gift or trade it to them.`,
		id: "wishlist",
		title: "Wishlist",
	},
	{
		about: (name: string) =>
			`The contracts ${name} works on at titan.tf servers, how far they are and the ones they finished.`,
		id: "contracts",
		title: "Contracts",
	},
	{
		about: (name: string) =>
			`Every reply ${name} wrote on other players' posts on titan.tf, newest first.`,
		id: "replies",
		title: "Replies",
	},
	{
		about: (name: string) =>
			`The threads ${name} started in the titan.tf forum, newest first.`,
		id: "forum",
		title: "Forum",
	},
	{
		about: (name: string) =>
			`The achievement coins ${name} struck on titan.tf, their years of service and what comes next.`,
		id: "achievements",
		title: "Achievements",
	},
	{
		about: (name: string) =>
			`${name}'s Team Fortress 2 statistics on titan.tf: kills, time played, classes, weapons and maps.`,
		id: "statistics",
		title: "Statistics",
	},
	{
		about: (name: string) =>
			`How ${name} plays on titan.tf servers: strengths, habits and how they change over time.`,
		id: "analysis",
		title: "Analysis",
	},
	{
		about: (name: string) =>
			`When and where ${name} played on titan.tf servers, session by session.`,
		id: "sessions",
		title: "Sessions",
	},
	{
		about: (name: string) =>
			`The MvM missions ${name} finished on titan.tf servers: times, stars, ranks and teams.`,
		id: "runs",
		title: "Runs",
	},
	{
		about: (name: string) =>
			`The trades and market listings of ${name} on titan.tf.`,
		id: "trades",
		title: "Trades",
	},
	{
		about: (name: string) =>
			`Read ${name}'s guestbook on titan.tf and write in it.`,
		id: "comments",
		title: "Guestbook",
	},
	{
		about: (name: string) => `What ${name} said in the game chat, for staff.`,
		id: "chat",
		title: "Chat",
	},
] as const;

export type ProfileTab = (typeof PROFILE_PAGES)[number]["id"];

/** A tab, or the Staff view of a staff member's profile (#1333). */
export type ProfilePlace = ProfileTab | "staff";

/** The id of the tabs' box: a link with this anchor scrolls to them. */
export const PROFILE_TABS_ID = "profile-tabs";

export const isProfileTab = (value: unknown): value is ProfileTab =>
	PROFILE_PAGES.some(({ id }) => id === value);

/** The address of a tab (or the Staff view) of a player's profile. */
export const profileHref = (steamId: string, place: ProfilePlace): string =>
	place === "activity" ? `/u/${steamId}` : `/u/${steamId}/${place}`;

/**
 * A tab as the place to go to: the page opens with the tabs in view, not at
 * the profile's header, which can be taller than the screen.
 */
export const profileTabHref = (steamId: string, tab: ProfileTab): string =>
	`${profileHref(steamId, tab)}#${PROFILE_TABS_ID}`;

/** The tab a profile's address is on; Activity for the profile itself. */
export function profileTabOf(pathname: string): ProfileTab {
	const [, , , tab] = pathname.split("/");
	return isProfileTab(tab) ? tab : "activity";
}

/** What a tab is called; "Staff" for the Staff view. */
export const placeTitle = (place: ProfilePlace): string =>
	PROFILE_PAGES.find(({ id }) => id === place)?.title ?? "Staff";

/** The page title of a tab, as the page and the tabs themselves set it. */
export const profileTitle = (name: string, place: ProfilePlace): string =>
	`${name} · ${place === "activity" ? "Profiles" : placeTitle(place)}`;

export const profileAbout = (name: string, place: ProfilePlace): string =>
	PROFILE_PAGES.find(({ id }) => id === place)?.about(name) ??
	`${name}'s work on the titan.tf team: level, team XP and recent actions.`;
