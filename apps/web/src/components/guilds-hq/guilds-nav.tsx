import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import Link from "next/link";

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

/** The tabs of the guilds area, in the look of the leaderboards' sub-nav. */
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
	return (
		<nav
			aria-label="Guilds"
			className="-mx-1 flex gap-1 overflow-x-auto border-b px-1 text-sm"
		>
			{items.map((item) =>
				item.href ? (
					<Link
						aria-current={item.id === current ? "page" : undefined}
						className={cn(
							"text-muted-foreground hover:text-foreground -mb-px border-b-2 px-2 py-2 whitespace-nowrap transition-colors",
							item.id === current
								? "border-foreground text-foreground"
								: "border-transparent"
						)}
						href={item.href as Route}
						key={item.id}
					>
						{item.title}
					</Link>
				) : null
			)}
		</nav>
	);
}
