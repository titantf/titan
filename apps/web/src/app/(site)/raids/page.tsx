import { Badge } from "@hype/ui/components/badge";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { SwordsIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { OpenSection } from "@/components/core/open-section";
import { EventsNav } from "@/components/events/events-nav";
import type { RaidsResponse } from "@/components/events/types";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { apiGet } from "@/lib/api";

export const metadata: Metadata = {
	description: "Today's daily raid: bonus gems and experience on one gamemode.",
	title: "Daily Raid",
};

export default async function RaidsPage() {
	// Failures reach (site)/error.tsx (retry) instead of a misleading empty state.
	const data = await apiGet<RaidsResponse>("/api/events/raids");
	return (
		<PageContainer>
			<PageHeader
				description="A new raid starts every day. Play on the raid gamemode for a boost in gems and experience points."
				title="Daily Raid"
			/>
			<EventsNav />
			<div className="grid gap-5 lg:grid-cols-[1fr_280px]">
				<div className="space-y-5">
					{data.current ? (
						<section className="bg-foreground text-background rounded-lg border p-6">
							<p className="text-background/70 flex items-center gap-2 text-xs tracking-wider uppercase">
								<SwordsIcon className="size-4" /> Today's raid ·{" "}
								{data.current.day}
							</p>
							<h2 className="mt-2 text-4xl font-semibold tracking-tight">
								{data.current.gamemode}
							</h2>
							<p className="text-background/80 mt-2 text-sm">
								2X gems and experience points on {data.current.gamemode}{" "}
								servers.
							</p>
							<OpenSection href="/servers">
								<Link
									className="bg-background text-foreground mt-4 inline-flex h-8 items-center rounded-lg px-3 text-sm font-medium"
									href="/servers"
								>
									Find a server
								</Link>
							</OpenSection>
						</section>
					) : (
						<Empty className="border border-dashed">
							<EmptyHeader>
								<EmptyTitle>No raid yet</EmptyTitle>
								<EmptyDescription>
									The next daily raid starts at 00:01 UTC.
								</EmptyDescription>
							</EmptyHeader>
						</Empty>
					)}
					<section>
						<h2 className="mb-2 text-sm font-semibold">Previous raids</h2>
						{data.history.length > 1 ? (
							<ul className="divide-y rounded-lg border">
								{data.history.slice(1).map((r) => (
									<li
										className="flex items-center justify-between px-3 py-2 text-sm"
										key={r.id}
									>
										<span>{r.gamemode}</span>
										<span className="text-muted-foreground font-mono text-xs">
											{r.day}
										</span>
									</li>
								))}
							</ul>
						) : (
							<p className="text-muted-foreground text-sm">No history yet.</p>
						)}
					</section>
				</div>
				<aside className="rounded-lg border p-3">
					<h2 className="mb-2 text-sm font-semibold">Raid rotation</h2>
					<div className="flex flex-wrap gap-1">
						{data.pool.map((g) => (
							<Badge
								key={g}
								variant={g === data.current?.gamemode ? "default" : "outline"}
							>
								{g}
							</Badge>
						))}
					</div>
					<p className="text-muted-foreground mt-2 text-xs">
						A random gamemode is picked daily; the same mode never runs twice in
						a row.
					</p>
				</aside>
			</div>
		</PageContainer>
	);
}
