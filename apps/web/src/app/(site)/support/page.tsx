import type { PageResult } from "@hype/contracts/pagination";
import type { HelpHome, TicketListItem } from "@hype/contracts/support";
import { buttonVariants } from "@hype/ui/components/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import type { LucideIcon } from "lucide-react";
import {
	BookOpenIcon,
	ClapperboardIcon,
	FlagIcon,
	PenLineIcon,
	PlusIcon,
	ServerIcon,
	ShieldIcon,
} from "lucide-react";
import type { Metadata, Route } from "next";
import Link from "next/link";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { FaqAccordion } from "@/components/support/faq-accordion";
import { ticketPath } from "@/components/support/format";
import { HelpSearch } from "@/components/support/help-search";
import { load } from "@/components/support/server-api";
import { SupportTabs } from "@/components/support/support-tabs";
import { TicketTable } from "@/components/support/ticket-table";
import { apiGet } from "@/lib/api";

export const metadata: Metadata = {
	description: "Help center, support tickets, reports and applications.",
	title: "Support",
};

const SHORTCUTS: {
	href: Route;
	icon: LucideIcon;
	title: string;
	description: string;
}[] = [
	{
		description: "Report a player, a bug or an exploit with evidence.",
		href: "/support/report",
		icon: FlagIcon,
		title: "Report",
	},
	{
		description: "Run for moderator or admin, or back a candidate.",
		href: "/apply",
		icon: ShieldIcon,
		title: "Staff applications",
	},
	{
		description: "Get paid in gems for videos on our servers.",
		href: "/sponsorship",
		icon: ClapperboardIcon,
		title: "Creator sponsorship",
	},
	{
		description: "Fund a community server in any gamemode, anywhere.",
		href: "/startups",
		icon: ServerIcon,
		title: "Sponsored servers",
	},
	{
		description: "Browse guides written by staff and players.",
		href: "/help",
		icon: BookOpenIcon,
		title: "Help Center",
	},
	{
		description: "Share what you know: write a help article.",
		href: "/help/new",
		icon: PenLineIcon,
		title: "Write an article",
	},
];

export default async function SupportPage() {
	const [help, tickets] = await Promise.all([
		apiGet<HelpHome>("/api/support/help"),
		load<PageResult<TicketListItem>>("/api/support/tickets", { limit: 5 }),
	]);
	return (
		<PageContainer>
			<SupportTabs />
			<PageHeader
				description="Search the help center, or open a ticket and our staff will get back to you."
				title="Support"
			/>
			<div className="mb-8 max-w-2xl">
				<HelpSearch size="lg" />
			</div>

			{tickets.ok ? (
				<section aria-labelledby="support-tickets" className="mb-10 space-y-4">
					<div className="flex flex-wrap items-end justify-between gap-2">
						<h2
							className="font-display text-2xl leading-none font-extrabold uppercase"
							id="support-tickets"
						>
							My tickets
						</h2>
						<div className="flex gap-2">
							<Link
								className={buttonVariants({ size: "sm", variant: "ghost" })}
								href="/tickets"
							>
								View all
							</Link>
							<Link
								className={buttonVariants({ size: "sm" })}
								href="/tickets/new"
							>
								<PlusIcon /> New ticket
							</Link>
						</div>
					</div>
					{tickets.data.items.length > 0 ? (
						<TicketTable hrefFor={ticketPath} items={tickets.data.items} />
					) : (
						<p className="bg-card text-muted-foreground rounded-2xl p-5 text-sm">
							You have no tickets. Search the help center first: most answers
							are already there.
						</p>
					)}
				</section>
			) : null}

			<section className="mb-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
				{SHORTCUTS.map((s) => (
					<Link className="group" href={s.href} key={s.href}>
						<Card
							className="group-hover:bg-muted/40 h-full transition-colors"
							size="sm"
						>
							<CardHeader>
								<CardTitle className="flex items-center gap-2">
									<s.icon className="size-4" /> {s.title}
								</CardTitle>
								<CardDescription>{s.description}</CardDescription>
							</CardHeader>
						</Card>
					</Link>
				))}
			</section>

			{help.featured.length > 0 ? (
				<section aria-labelledby="support-faq" className="mb-10 space-y-4">
					<h2
						className="font-display text-2xl leading-none font-extrabold uppercase"
						id="support-faq"
					>
						Frequently asked
					</h2>
					<FaqAccordion items={help.featured} />
				</section>
			) : null}

			<section aria-labelledby="support-topics" className="space-y-4">
				<h2
					className="font-display text-2xl leading-none font-extrabold uppercase"
					id="support-topics"
				>
					Topics
				</h2>
				<div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
					{help.categories
						.filter((c) => c.top.length > 0)
						.map((c) => (
							<Card key={c.id} size="sm">
								<CardHeader>
									<CardTitle>
										<Link
											className="hover:underline"
											href={`/help/topics/${c.id}` as Route}
										>
											{c.name}
										</Link>{" "}
										<span className="text-muted-foreground text-xs font-normal">
											({c.articleCount})
										</span>
									</CardTitle>
								</CardHeader>
								<CardContent>
									<ul className="space-y-1.5 text-sm">
										{c.top.map((a) => (
											<li key={a.number}>
												<Link
													className="text-muted-foreground hover:text-foreground"
													href={`/help/article/${a.number}` as Route}
												>
													{a.title}
												</Link>
											</li>
										))}
									</ul>
								</CardContent>
							</Card>
						))}
				</div>
				<div className="bg-card flex flex-wrap items-center justify-between gap-3 rounded-2xl p-4">
					<p className="text-sm">Can't find what you're looking for?</p>
					<Link
						className={buttonVariants({ size: "sm", variant: "outline" })}
						href="/tickets/new"
					>
						Open a ticket
					</Link>
				</div>
			</section>
		</PageContainer>
	);
}
