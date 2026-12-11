import { hasRole } from "@hype/auth/role-rank";
import { filterByWords, searchWords } from "@hype/contracts/search-words";
import type {
	ArticleCard,
	HelpCategory,
	Person,
} from "@hype/contracts/support";
import { buttonVariants } from "@hype/ui/components/button";
import type { Metadata, Route } from "next";
import Link from "next/link";
import { ListSearch } from "@/components/site/list-search";
import { NoMatches, SearchSummary } from "@/components/site/list-search-states";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { ReviewTable, TopicManager } from "@/components/support/help-admin";
import { load } from "@/components/support/server-api";
import { StaffDenied } from "@/components/support/staff-denied";
import { apiGet } from "@/lib/api";
import { getMe } from "@/lib/session";

export const metadata: Metadata = { title: "Help Articles" };

type Row = ArticleCard & { author: Person; html: string };
const OBJECT_ID = /^[a-f0-9]{24}$/iu;

/** What a review search reads: number, title, topic, author name and SteamID. */
const rowText = (a: Row) =>
	[
		`#${a.number}`,
		a.title,
		a.category.name,
		a.author.name,
		a.author.steamId ?? "",
	].join(" ");

export default async function AdminHelpPage({
	searchParams,
}: {
	searchParams: Promise<{ q?: string; userId?: string }>;
}) {
	const { q = "", userId } = await searchParams;
	const filter = userId && OBJECT_ID.test(userId) ? userId : undefined;
	const words = searchWords(q);
	const [res, me, cats] = await Promise.all([
		load<{ pending: Row[]; rejected: Row[] }>("/api/support/admin/help", {
			userId: filter,
		}),
		getMe(),
		apiGet<{ items: HelpCategory[] }>("/api/support/help/categories"),
	]);
	if (!res.ok) {
		return (
			<PageContainer>
				<PageHeader title="Help Articles" />
				<StaffDenied status={res.status} />
			</PageContainer>
		);
	}
	const pending = filterByWords(res.data.pending, q, rowText);
	const rejected = filter ? [] : filterByWords(res.data.rejected, q, rowText);
	const count = pending.length + rejected.length;
	const clearHref = (
		filter ? `/admin/support/help?userId=${filter}` : "/admin/support/help"
	) as Route;
	return (
		<PageContainer>
			<PageHeader
				actions={
					filter ? (
						<Link
							className={buttonVariants({ size: "sm", variant: "outline" })}
							href="/admin/support/help"
						>
							Clear user filter
						</Link>
					) : null
				}
				description="Player-written articles awaiting review. Review in full on the article page."
				title="Help Articles"
			/>
			<div className="mb-6 max-w-xl space-y-2">
				<ListSearch
					label="Search help articles"
					placeholder="Search by title, topic, number, author or SteamID"
				/>
				<SearchSummary
					clearHref={clearHref}
					count={count}
					noun={["article", "articles"]}
					query={words.length > 0 ? q : ""}
				/>
			</div>
			{words.length > 0 && count === 0 ? (
				<div className="mb-8">
					<NoMatches clearHref={clearHref} query={q} what="articles" />
				</div>
			) : (
				<>
					<section className="mb-8 space-y-3">
						<h2 className="font-semibold">
							{filter ? "Articles by user" : "Pending"}
						</h2>
						<ReviewTable
							empty={words.length > 0 ? "No match." : "Nothing to review."}
							rows={pending}
							words={words}
						/>
					</section>
					{filter ? null : (
						<section className="mb-8 space-y-3">
							<h2 className="font-semibold">Rejected</h2>
							<ReviewTable
								empty={words.length > 0 ? "No match." : "No rejected articles."}
								rows={rejected}
								words={words}
							/>
						</section>
					)}
				</>
			)}
			{me && hasRole(me.user.role, "admin") ? (
				<section className="space-y-3">
					<h2 className="font-semibold">Topics</h2>
					<TopicManager topics={cats.items} />
				</section>
			) : null}
		</PageContainer>
	);
}
