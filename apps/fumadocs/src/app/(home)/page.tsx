import type { LucideIcon } from "lucide-react";
import {
	BookOpen,
	Coins,
	Dices,
	Gavel,
	LifeBuoy,
	Terminal,
	Trophy,
	Users,
} from "lucide-react";
import Link from "next/link";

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
		description: "Events, raids, workshop, votes, LFG, emotes and couples.",
		href: "/docs/community",
		icon: Users,
		title: "Community",
	},
	{
		description: "FAQ, reports, tickets, applications and downloads.",
		href: "/docs/help",
		icon: LifeBuoy,
		title: "Help center",
	},
];

export default function HomePage() {
	return (
		<main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-12 px-4 py-16 md:py-24">
			<header className="flex flex-col gap-4">
				<p className="text-fd-muted-foreground font-mono text-xs tracking-widest uppercase">
					titan.tf Docs
				</p>
				<h1 className="max-w-2xl text-4xl font-semibold tracking-tight md:text-5xl">
					Hang out, and have fun.
				</h1>
				<p className="text-fd-muted-foreground max-w-2xl text-lg">
					titan.tf has run Team Fortress 2 community servers since 2015. Here is
					everything you need to know: the servers, the rules, the economy and
					how to get help.
				</p>
				<div className="flex flex-wrap gap-2 pt-2">
					<Link
						className="bg-fd-primary text-fd-primary-foreground inline-flex h-9 items-center rounded-md px-4 text-sm font-medium transition-opacity hover:opacity-90"
						href="/docs"
					>
						Read the docs
					</Link>
					<a
						className="hover:bg-fd-accent inline-flex h-9 items-center rounded-md border px-4 text-sm font-medium transition-colors"
						href={siteHref("/")}
					>
						Back to titan.tf
					</a>
				</div>
			</header>

			<section className="bg-fd-border grid gap-px overflow-hidden rounded-lg border sm:grid-cols-2 lg:grid-cols-4">
				{sections.map(({ description, href, icon: Icon, title }) => (
					<Link
						className="group bg-fd-background hover:bg-fd-accent flex flex-col gap-2 p-5 transition-colors"
						href={href}
						key={href}
					>
						<Icon className="text-fd-muted-foreground group-hover:text-fd-foreground size-4 transition-colors" />
						<span className="text-sm font-medium">{title}</span>
						<span className="text-fd-muted-foreground text-sm">
							{description}
						</span>
					</Link>
				))}
			</section>
		</main>
	);
}
