import { SubNav } from "@/components/site/sub-nav";

export interface GuildLinks {
	board: string;
	/** Null without a guild. */
	hq: string | null;
	/** The guild's manage page: members, invites, ranks, settings. */
	manage: string;
	/** Last week's recap; null without a guild, absent until it exists. */
	results?: string | null;
}

export type GuildsPage = "board" | "hq" | "results";

/** The tabs of the guilds area: the site's one SubNav. */
export function GuildsNav({
	current,
	links,
}: {
	/** The lit tab; null on a page no tab stands for (another guild's HQ). */
	current: GuildsPage | null;
	links: GuildLinks;
}) {
	const items: {
		href: string | null | undefined;
		id: GuildsPage;
		title: string;
	}[] = [
		{ href: links.board, id: "board", title: "Guilds board" },
		{ href: links.hq, id: "hq", title: "Your guild" },
		{ href: links.results, id: "results", title: "Last week" },
	];
	const shown = items.flatMap((item) =>
		item.href
			? [{ active: item.id === current, href: item.href, title: item.title }]
			: []
	);
	// A lone tab is no choice: viewers without a guild see the board only.
	if (shown.length < 2) {
		return null;
	}
	return <SubNav className="mb-0" items={shown} label="Guilds" />;
}
