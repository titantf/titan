import type { ReactNode } from "react";

import { SectionCount, TodoMark } from "@/components/site/section-count";
import { SubNav } from "@/components/site/sub-nav";

export interface GuildLinks {
	board: string;
	/** `hq` and `results` are a guild the viewer is not in (root reads it). */
	foreign?: boolean;
	/** Null without a guild. */
	hq: string | null;
	/** Find a guild to join; absent once the viewer has one. */
	join?: string | null;
	/** The whole log of the guild on the page; absent where it is not shown. */
	log?: string | null;
	/** The guild's manage page: members, invites, ranks, settings. */
	manage: string;
	/** Last week's recap; null without a guild, absent until it exists. */
	results?: string | null;
}

export type GuildsPage = "board" | "hq" | "join" | "results";

/** The tabs of the guilds area: the site's one SubNav. */
export function GuildsNav({
	className,
	current,
	links,
}: {
	className?: string;
	/** The lit tab; null on a page no tab stands for (another guild's HQ). */
	current: GuildsPage | null;
	links: GuildLinks;
}) {
	const items: {
		href: string | null | undefined;
		id: GuildsPage;
		/** What is new or waits behind the tab (#1869). */
		mark?: ReactNode;
		title: string;
	}[] = [
		{
			href: links.board,
			id: "board",
			mark: <TodoMark kinds={["guild-invite"]} />,
			title: "Guilds board",
		},
		{ href: links.join, id: "join", title: "Join a guild" },
		{
			href: links.hq,
			id: "hq",
			mark: links.foreign ? null : (
				<SectionCount
					kinds={["guild-request"]}
					sections={["guild-contracts", "guild-posts"]}
				/>
			),
			title: links.foreign ? "Guild HQ" : "Your guild",
		},
		{
			href: links.results,
			id: "results",
			mark: links.foreign ? null : (
				<SectionCount sections={["guilds"]} todo={false} />
			),
			title: "Last week",
		},
	];
	const shown = items.flatMap((item) =>
		item.href
			? [
					{
						active: item.id === current,
						href: item.href,
						title: (
							<>
								{item.title}
								{item.mark}
							</>
						),
					},
				]
			: []
	);
	// A lone tab is no choice.
	if (shown.length < 2) {
		return null;
	}
	return <SubNav className={className} items={shown} label="Guilds" />;
}
