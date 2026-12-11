import { Badge } from "@hype/ui/components/badge";
import { Button } from "@hype/ui/components/button";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { Input } from "@hype/ui/components/input";
import type { Metadata, Route } from "next";
import Link from "next/link";
import { Flag } from "@/components/core/flag";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import {
	AuthorAvatar,
	AuthorLine,
	profileHref,
} from "@/components/social/author";
import { ProfileLookup } from "@/components/social/profile-lookup";
import type { ProfileDirectory } from "@/components/social/types";
import { apiGet } from "@/lib/api";

export const metadata: Metadata = {
	description: "Find players by name, SteamID, profile id or custom URL.",
	title: "Profiles",
};

interface Props {
	searchParams: Promise<{ page?: string; q?: string }>;
}

const PAGE_SIZE = 30;

/** Legacy profiles.php search form + a player directory. */
export default async function ProfilesPage({ searchParams }: Props) {
	const { q = "", page = "1" } = await searchParams;
	const pageNum = Math.max(1, Number.parseInt(page, 10) || 1);
	const data = await apiGet<ProfileDirectory>("/api/social/profiles", {
		limit: PAGE_SIZE,
		page: pageNum,
		q: q || undefined,
	});
	const pageHref = (p: number) =>
		`/profiles?${new URLSearchParams({ ...(q ? { q } : {}), page: String(p) })}` as Route;
	return (
		<PageContainer>
			<PageHeader
				description="Find players by name, SteamID, profile id or custom URL."
				title="Profiles"
			/>
			<div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
				<section className="space-y-3">
					<form action="/profiles" className="flex gap-2">
						<Input
							aria-label="Search players"
							defaultValue={q}
							maxLength={64}
							name="q"
							placeholder="Search by name"
						/>
						<Button type="submit" variant="outline">
							Search
						</Button>
					</form>
					{data.items.length === 0 ? (
						<Empty className="border border-dashed">
							<EmptyHeader>
								<EmptyTitle>No players found</EmptyTitle>
								<EmptyDescription>Try a different name.</EmptyDescription>
							</EmptyHeader>
						</Empty>
					) : (
						<ul className="divide-y rounded-lg border">
							{data.items.map((p) => (
								<li className="flex items-center gap-3 px-3 py-2" key={p.id}>
									<Link
										aria-label={p.name}
										href={profileHref(p.steamId)}
										prefetch={false}
									>
										<AuthorAvatar author={p} size="sm" />
									</Link>
									<AuthorLine author={p} className="flex-1" />
									{p.country ? (
										<span className="text-muted-foreground inline-flex items-center gap-1.5 text-xs">
											<Flag code={p.countryCode} />
											<span className="hidden sm:inline">{p.country}</span>
										</span>
									) : null}
									{p.online ? <Badge variant="outline">Online</Badge> : null}
								</li>
							))}
						</ul>
					)}
					{data.pages > 1 ? (
						<div className="flex items-center justify-between text-sm">
							<Button
								disabled={pageNum <= 1}
								render={
									pageNum > 1 ? (
										<Link href={pageHref(pageNum - 1)} />
									) : undefined
								}
								size="sm"
								variant="outline"
							>
								Previous
							</Button>
							<span className="text-muted-foreground">
								Page {pageNum} of {data.pages}
							</span>
							<Button
								disabled={pageNum >= data.pages}
								render={
									pageNum < data.pages ? (
										<Link href={pageHref(pageNum + 1)} />
									) : undefined
								}
								size="sm"
								variant="outline"
							>
								Next
							</Button>
						</div>
					) : null}
				</section>
				<aside>
					<ProfileLookup />
				</aside>
			</div>
		</PageContainer>
	);
}
