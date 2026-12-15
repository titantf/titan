import type { HelpHome } from "@hype/contracts/support";
import { buttonVariants } from "@hype/ui/components/button";
import {
	Card,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import { PenLineIcon, UserIcon } from "lucide-react";
import type { Metadata, Route } from "next";
import Link from "next/link";
import { Num } from "@/components/core/num";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { SectionTitle } from "@/components/site/section-title";
import { FaqAccordion } from "@/components/support/faq-accordion";
import { HelpSearch } from "@/components/support/help-search";
import { SupportTabs } from "@/components/support/support-tabs";
import { apiGet } from "@/lib/api";
import { getMe } from "@/lib/session";

export const metadata: Metadata = {
	description: "Guides, FAQ and articles written by staff and players.",
	title: "Help Center",
};

export default async function HelpPage() {
	const [help, me] = await Promise.all([
		apiGet<HelpHome>("/api/support/help"),
		getMe(),
	]);
	const topics = [
		...help.categories,
		...(help.generalCount > 0
			? [
					{
						articleCount: help.generalCount,
						description: "Articles that do not belong to a topic.",
						id: "general",
						name: "General",
					},
				]
			: []),
	];
	return (
		<PageContainer>
			<SupportTabs />
			<PageHeader
				actions={
					<Link className={buttonVariants({ size: "sm" })} href="/help/new">
						<PenLineIcon /> New article
					</Link>
				}
				description="Search the knowledge base or browse by topic."
				title="Need help?"
			/>
			<div className="mb-8 max-w-2xl">
				<HelpSearch size="lg" />
			</div>
			{me ? (
				<Link className="group mb-6 block" href={"/help/topics/my" as Route}>
					<Card className="transition-colors group-hover:bg-muted/40" size="sm">
						<CardHeader>
							<CardTitle className="flex items-center gap-2">
								<UserIcon className="size-4" /> My articles
							</CardTitle>
							<CardDescription>
								You have written {help.myArticleCount}{" "}
								{help.myArticleCount === 1 ? "article" : "articles"}.
							</CardDescription>
						</CardHeader>
					</Card>
				</Link>
			) : null}
			<section aria-labelledby="help-topics" className="mb-10 space-y-4">
				<SectionTitle id="help-topics">Topics</SectionTitle>
				{topics.length === 0 ? (
					<p className="rounded-2xl bg-card p-5 text-muted-foreground text-sm">
						No articles are published yet. Search above, or open a ticket and
						staff will answer you.
					</p>
				) : (
					<div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
						{topics.map((c) => (
							<Link
								className="group"
								href={`/help/topics/${c.id}` as Route}
								key={c.id}
							>
								<Card
									className="h-full transition-colors group-hover:bg-muted/40"
									size="sm"
								>
									<CardHeader>
										<CardTitle>{c.name}</CardTitle>
										<CardDescription className="line-clamp-2">
											{c.description}
										</CardDescription>
										<p className="text-muted-foreground text-xs">
											<Num value={c.articleCount} />{" "}
											{c.articleCount === 1 ? "page" : "pages"}
										</p>
									</CardHeader>
								</Card>
							</Link>
						))}
					</div>
				)}
			</section>
			{help.featured.length > 0 ? (
				<section aria-labelledby="help-faq" className="space-y-4">
					<SectionTitle id="help-faq">Frequently asked</SectionTitle>
					<FaqAccordion items={help.featured} />
				</section>
			) : null}
		</PageContainer>
	);
}
