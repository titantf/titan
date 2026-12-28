import type { PageResult } from "@hype/contracts/pagination";
import type { TicketListItem } from "@hype/contracts/support";
import { buttonVariants } from "@hype/ui/components/button";
import {
	Card,
	CardAction,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import { PlusIcon } from "lucide-react";
import type { Metadata, Route } from "next";
import Link from "next/link";
import { HELP_URL } from "@/components/core/docs-link";
import { breadcrumbList, JsonLd } from "@/components/seo/json-ld";
import { CardArt } from "@/components/site/card-art";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { HelpSearch } from "@/components/support/help-search";
import { HELP_TOPICS } from "@/components/support/help-topics";
import { requestPath } from "@/components/support/request-path";
import { load } from "@/components/support/server-api";
import { SupportTabs } from "@/components/support/support-tabs";
import { TicketTable } from "@/components/support/ticket-table";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({
	description:
		"Titan support for TF2 players: search for help, read the most asked questions by topic, report a player or a bug, and open a ticket for staff to answer.",
	path: "/support",
	title: "Support",
});

const SHORTCUTS: {
	href: Route;
	/** Card picture in public/art (see CardArt). */
	art: string;
	title: string;
	description: string;
}[] = [
	{
		art: "/art/site/report.svg",
		description: "Report a player, a bug or an exploit with evidence.",
		href: "/support/report",
		title: "Report",
	},
	{
		art: "/art/site/staff.svg",
		description: "Run for moderator or admin, or back a candidate.",
		href: "/apply",
		title: "Staff applications",
	},
	{
		art: "/art/tf2/directors-vision.webp",
		description: "Get paid in gems for videos on our servers.",
		href: "/sponsorship",
		title: "Creator sponsorship",
	},
	{
		art: "/art/site/server.svg",
		description: "Fund your own server in any gamemode, anywhere.",
		href: "/servers/sponsored",
		title: "Sponsored servers",
	},
	{
		art: "/art/tf2/spellbook-magazine.webp",
		description: "Every guide, and what players ask most.",
		href: HELP_URL as Route,
		title: "Help",
	},
	{
		art: "/art/site/clipboard.svg",
		description: "Tickets players made public, with the answers.",
		href: "/support/topics",
		title: "Public topics",
	},
];

export default async function SupportPage() {
	const tickets = await load<PageResult<TicketListItem>>(
		"/api/support/tickets",
		{ limit: 5 }
	);
	return (
		<PageContainer>
			<JsonLd data={breadcrumbList([{ name: "Support", path: "/support" }])} />
			<SupportTabs />
			<PageHeader
				description="Search for help, or open a ticket and our staff will get back to you."
				title="Support"
			/>
			<div className="mb-8 max-w-2xl">
				<HelpSearch />
			</div>

			{tickets.ok ? (
				<section aria-labelledby="support-tickets" className="mb-10 space-y-4">
					<div className="flex flex-wrap items-end justify-between gap-2">
						<h2
							className="font-display font-extrabold text-2xl uppercase leading-none"
							id="support-tickets"
						>
							My requests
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
						<TicketTable hrefFor={requestPath} items={tickets.data.items} />
					) : (
						<p className="rounded-2xl bg-card p-5 text-muted-foreground text-sm">
							You have no requests. Search for help first: most answers are
							already there.
						</p>
					)}
				</section>
			) : null}

			<section className="mb-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
				{SHORTCUTS.map((s) => (
					<Link className="group" href={s.href} key={s.href}>
						<Card
							className="h-full transition-colors group-hover:bg-tint-strong"
							size="sm"
						>
							<CardHeader className="gap-x-3">
								<CardTitle>{s.title}</CardTitle>
								<CardDescription>{s.description}</CardDescription>
								<CardAction>
									<CardArt size="sm" src={s.art} />
								</CardAction>
							</CardHeader>
						</Card>
					</Link>
				))}
			</section>

			<section aria-labelledby="support-topics" className="space-y-4">
				<h2
					className="font-display font-extrabold text-2xl uppercase leading-none"
					id="support-topics"
				>
					Topics
				</h2>
				<div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
					{HELP_TOPICS.map((topic) => (
						<Card key={topic.href} size="sm">
							<CardHeader>
								<CardTitle>
									<Link className="hover:underline" href={topic.href as Route}>
										{topic.title}
									</Link>
								</CardTitle>
							</CardHeader>
							<CardContent>
								<ul className="space-y-1.5 text-sm">
									{topic.questions.map((question) => (
										<li key={question.number}>
											<Link
												className="text-muted-foreground hover:text-foreground"
												href={question.href as Route}
											>
												{question.question}
											</Link>
										</li>
									))}
								</ul>
							</CardContent>
						</Card>
					))}
				</div>
				<div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-card p-4">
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
