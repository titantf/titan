// Every "New" badge of the site, in one place: its id (what is saved per
// viewer, so never rename one) and the section whose pages clear it.
// To mark something as new: add it here, then draw `<NewBadge id="..." />`
// (components/site/new-badge.tsx) or set `newBadge` on its nav entry
// (config/nav.ts). Remove the entry when the section is no longer new.

export const NEW_BADGES = {
	arcade: "/arcade",
	guilds: "/guilds",
	studio: "/sfm",
	"titan-farm": "/arcade/farm",
} as const satisfies Record<string, string>;

export type NewBadgeId = keyof typeof NEW_BADGES;

const inSection = (pathname: string, href: string) =>
	pathname === href || pathname.startsWith(`${href}/`);

/**
 * The badges that opening `pathname` clears: those of every section the page
 * is in (the farm page is in Titan Farm and in the Arcade).
 */
export function badgesOpenedBy(pathname: string): NewBadgeId[] {
	return (Object.keys(NEW_BADGES) as NewBadgeId[]).filter((id) =>
		inSection(pathname, NEW_BADGES[id])
	);
}
