import {
	BookOpen,
	Coins,
	Dices,
	Gavel,
	LifeBuoy,
	type LucideIcon,
	Terminal,
	Trophy,
	Users,
} from "lucide-react";
import Link from "next/link";

import { SiteFooter } from "@/components/site-footer";
import { siteHref } from "@/lib/shared";

interface Section {
	description: string;
	href: string;
	icon: LucideIcon;
	title: string;
}

const sections: Section[] = [
	{
		description:
			"Signing in with Steam, finding a server, settings, levels and XP.",
		href: "/docs/getting-started",
		icon: BookOpen,
		title: "Getting started",
	},
	{
		description: "Community rules and gamemode rules.",
		href: "/docs/rules",
		icon: Gavel,
		title: "Rules",
	},
	{
		description: "Chat commands you can use on our game servers.",
		href: "/docs/commands",
		icon: Terminal,
		title: "Commands",
	},
	{
		description: "Credits, gems, lucky coins, the shop, market and trading.",
		href: "/docs/economy",
		icon: Coins,
		title: "Economy",
	},
	{
		description: "Coinflips, jackpot, lottery, Break the Safe and giveaways.",
		href: "/docs/casino",
		icon: Dices,
		title: "Casino",
	},
	{
		description: "Battle pass, quests, challenges and dailies.",
		href: "/docs/progression",
		icon: Trophy,
		title: "Progression",
	},
	{
		description: "Events, raids, workshop, votes, parties, emotes and couples.",
		href: "/docs/community",
		icon: Users,
		title: "Community",
	},
	{
		description: "FAQ, reports, tickets, applications and downloads.",
		href: "/docs/help",
		icon: LifeBuoy,
		title: "Help Center",
	},
];

export default function HomePage() {
	return (
		<main
			className="flex w-full min-w-0 flex-col gap-10 px-4 pt-8 pb-16 [grid-area:main] md:px-8 md:pt-12 xl:px-12"
			id="docs-home"
		>
			<header className="flex flex-col gap-3">
				<h1 className="text-balance font-display font-extrabold text-[clamp(1.75rem,8.6vw,2.5rem)] uppercase leading-[0.95]">
					Titan Docs
				</h1>
				<p className="max-w-prose text-[15px] text-fd-muted-foreground">
					Titan has run Team Fortress 2 community servers since 2015. Here is
					everything you need to know: the servers, the rules, the economy and
					how to get help.
				</p>
				<div className="flex flex-wrap gap-2 pt-2">
					<Link
						className="inline-flex h-10 items-center rounded-full bg-fd-foreground px-5 font-semibold text-fd-background text-sm transition-opacity hover:opacity-90"
						href="/docs"
					>
						Start here
					</Link>
					<a
						className="inline-flex h-10 items-center rounded-full bg-fd-secondary px-5 font-semibold text-fd-secondary-foreground text-sm transition-colors hover:bg-fd-accent"
						href={siteHref("/")}
					>
						Back to Titan
					</a>
				</div>
			</header>

			<section aria-labelledby="docs-topics" className="flex flex-col gap-4">
				<h2
					className="font-display font-extrabold text-2xl uppercase leading-none"
					id="docs-topics"
				>
					Topics
				</h2>
				<div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
					{sections.map(({ description, href, icon: Icon, title }) => (
						<Link
							className="group flex gap-3 rounded-xl bg-fd-card p-4 transition-colors hover:bg-fd-accent"
							href={href}
							key={href}
						>
							<span className="grid size-10 shrink-0 place-items-center rounded-full bg-fd-brand/15 text-fd-brand-text">
								<Icon aria-hidden="true" className="size-5" />
							</span>
							<span className="flex min-w-0 flex-col gap-1">
								<span className="font-semibold text-[15px]">{title}</span>
								<span className="text-fd-muted-foreground text-sm">
									{description}
								</span>
							</span>
						</Link>
					))}
				</div>
			</section>

			<SiteFooter className="mt-4" />
		</main>
	);
}
