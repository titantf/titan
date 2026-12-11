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
				<p className="font-mono text-fd-muted-foreground text-xs uppercase tracking-widest">
					titan.tf Docs
				</p>
				<h1 className="max-w-2xl font-semibold text-4xl tracking-tight md:text-5xl">
					Hang out, and have fun.
				</h1>
				<p className="max-w-2xl text-fd-muted-foreground text-lg">
					titan.tf has run Team Fortress 2 community servers since 2015. Here is
					everything you need to know: the servers, the rules, the economy and
					how to get help.
				</p>
				<div className="flex flex-wrap gap-2 pt-2">
					<Link
						className="inline-flex h-9 items-center rounded-md bg-fd-primary px-4 font-medium text-fd-primary-foreground text-sm transition-opacity hover:opacity-90"
						href="/docs"
					>
						Read the docs
					</Link>
					<a
						className="inline-flex h-9 items-center rounded-md border px-4 font-medium text-sm transition-colors hover:bg-fd-accent"
						href={siteHref("/")}
					>
						Back to titan.tf
					</a>
				</div>
			</header>

			<section className="grid gap-px overflow-hidden rounded-lg border bg-fd-border sm:grid-cols-2 lg:grid-cols-4">
				{sections.map(({ description, href, icon: Icon, title }) => (
					<Link
						className="group flex flex-col gap-2 bg-fd-background p-5 transition-colors hover:bg-fd-accent"
						href={href}
						key={href}
					>
						<Icon className="size-4 text-fd-muted-foreground transition-colors group-hover:text-fd-foreground" />
						<span className="font-medium text-sm">{title}</span>
						<span className="text-fd-muted-foreground text-sm">
							{description}
						</span>
					</Link>
				))}
			</section>
		</main>
	);
}
