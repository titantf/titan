import type { GuildSummary, MyGuilds } from "@hype/contracts/guilds";
import { GUILD_BASE_SEATS } from "@hype/contracts/guilds-rules";
import type { PageResult } from "@hype/contracts/pagination";
import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { SearchIcon } from "lucide-react";
import type { Metadata, Route } from "next";
import Link from "next/link";

import { GuildTable } from "@/components/guilds/guild-table";
import { MyGuildPanel } from "@/components/guilds/my-guild-panel";
import { GuildsNav } from "@/components/guilds-hq/guilds-nav";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { apiGetForPage, apiGetOrNull } from "@/lib/api";
import { getMe } from "@/lib/session";

export const metadata: Metadata = {
	description: "Player guilds ranked by the total XP of their members.",
	title: "Guilds",
};

const PAGE_SIZE = 25;

interface Props {
	searchParams: Promise<Record<string, string | string[] | undefined>>;
}

const one = (v: string | string[] | undefined) =>
	(Array.isArray(v) ? v[0] : v) ?? "";

function pageHref(page: number, q: string): Route {
	const params = new URLSearchParams();
	if (q) {
		params.set("q", q);
	}
	if (page > 1) {
		params.set("page", String(page));
	}
	const qs = params.toString();
	return (qs ? `/guilds?${qs}` : "/guilds") as Route;
}

/** /guilds: your guild, invites, and the guild leaderboard. */
export default async function GuildsPage({ searchParams }: Props) {
	const query = await searchParams;
	const q = one(query.q).trim().slice(0, 32);
	const page = Math.min(
		10_000,
		Math.max(1, Number.parseInt(one(query.page), 10) || 1)
	);
	const me = await getMe();
	const [list, mine] = await Promise.all([
		apiGetForPage<PageResult<GuildSummary>>("/api/guilds", {
			limit: PAGE_SIZE,
			page,
			q: q || undefined,
		}),
		me ? apiGetOrNull<MyGuilds>("/api/guilds/me") : null,
	]);
	const ownTag = mine?.membership?.guild.tag;
	return (
		<PageContainer className="space-y-6">
			<GuildsNav
				current="board"
				links={{
					board: "/guilds",
					hq: ownTag ? `/guilds/${encodeURIComponent(ownTag)}` : null,
					manage: ownTag
						? `/guilds/${encodeURIComponent(ownTag)}/manage`
						: "/guilds",
					results: ownTag
						? `/guilds/${encodeURIComponent(ownTag)}/results`
						: null,
				}}
			/>
			<PageHeader
				description={`Team up with ${GUILD_BASE_SEATS} players. Guilds are ranked by the total XP of their members.`}
				title="Guilds"
			/>
			<MyGuildPanel mine={mine} />
			<section aria-labelledby="guild-board" className="space-y-3">
				<div className="flex flex-wrap items-end justify-between gap-3">
					<h2 className="font-semibold text-lg" id="guild-board">
						{q ? `Guilds matching "${q}"` : "Leaderboard"}
					</h2>
					<search>
						<form action="/guilds" className="flex gap-2">
							<Input
								aria-label="Search by tag or name"
								className="w-56"
								defaultValue={q}
								maxLength={32}
								name="q"
								placeholder="Tag or name"
							/>
							<Button size="sm" type="submit" variant="outline">
								<SearchIcon /> Search
							</Button>
						</form>
					</search>
				</div>
				{list.items.length > 0 ? (
					<GuildTable items={list.items} />
				) : (
					<p className="rounded-xl bg-tint p-6 text-center text-muted-foreground text-sm">
						{q
							? "No guild matches that tag or name."
							: "No guilds yet. Be the first to start one."}
					</p>
				)}
				{list.pages > 1 ? (
					<nav
						aria-label="Leaderboard pages"
						className="flex items-center justify-between text-sm"
					>
						{page > 1 ? (
							<Link className="hover:underline" href={pageHref(page - 1, q)}>
								Previous
							</Link>
						) : (
							<span />
						)}
						<span className="text-muted-foreground">
							Page {list.page} of {list.pages}
						</span>
						{page < list.pages ? (
							<Link className="hover:underline" href={pageHref(page + 1, q)}>
								Next
							</Link>
						) : (
							<span />
						)}
					</nav>
				) : null}
			</section>
		</PageContainer>
	);
}
