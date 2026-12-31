import type {
	GuildRankingBoard,
	GuildSummary,
	MyGuilds,
} from "@hype/contracts/guilds";
import {
	GUILD_BASE_SEATS,
	SEASON_POINT_XP,
} from "@hype/contracts/guilds-rules";
import type { PageResult } from "@hype/contracts/pagination";
import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { SearchIcon } from "lucide-react";
import type { Metadata, Route } from "next";
import Link from "next/link";

import { GuildList } from "@/components/guilds/guild-list";
import { MyGuildPanel } from "@/components/guilds/my-guild-panel";
import { GuildsNav } from "@/components/guilds-hq/guilds-nav";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { ScopeChip } from "@/components/stats/board-scope-bar";
import { apiGetForPage, apiGetOrNull } from "@/lib/api";
import { formatNumber } from "@/lib/format";
import { pageMetadata } from "@/lib/seo";
import { getMe } from "@/lib/session";

export const metadata: Metadata = pageMetadata({
	description:
		"Player guilds ranked by this season's XP and weekly contract points of their members.",
	path: "/guilds",
	title: "Guilds",
});

const PAGE_SIZE = 25;

interface Props {
	searchParams: Promise<Record<string, string | string[] | undefined>>;
}

const one = (v: string | string[] | undefined) =>
	(Array.isArray(v) ? v[0] : v) ?? "";

const guildHref = (tag: string) => `/guilds/${encodeURIComponent(tag)}`;

/** The board with a search: the list starts at the top. */
function boardHref(q: string, board: GuildRankingBoard): Route {
	const params = new URLSearchParams();
	if (board === "all") {
		params.set("board", "all");
	}
	if (q) {
		params.set("q", q);
	}
	const qs = params.toString();
	return (qs ? `/guilds?${qs}` : "/guilds") as Route;
}

/** Why the list is empty: past its last page, no match, or no guild at all. */
function NoGuilds({
	board,
	q,
	total,
}: {
	board: GuildRankingBoard;
	q: string;
	total: number;
}) {
	let why = "No guilds yet. Be the first to start one.";
	if (total > 0) {
		why = "There are no more guilds on this page.";
	} else if (q) {
		why = "No guild has a tag, or a word in its name, that starts with that.";
	}
	return (
		<div className="space-y-3 rounded-xl bg-tint p-6 text-center text-muted-foreground text-sm">
			<p>{why}</p>
			{total > 0 ? (
				<Button
					nativeButton={false}
					render={<Link href={boardHref(q, board)} />}
					size="sm"
					variant="outline"
				>
					Go to the first page
				</Button>
			) : null}
		</div>
	);
}

/** Search by tag or name: a plain form, so the result has its own address. */
function GuildSearch({ board, q }: { board: GuildRankingBoard; q: string }) {
	return (
		<search className="w-full sm:w-auto">
			<form action="/guilds" className="flex gap-2">
				{board === "all" ? (
					<input name="board" type="hidden" value="all" />
				) : null}
				<Input
					aria-label="Search by tag or name"
					className="min-w-0 flex-1 sm:w-56 sm:flex-none"
					defaultValue={q}
					maxLength={32}
					name="q"
					placeholder="Tag or name"
				/>
				<Button type="submit" variant="secondary">
					<SearchIcon /> Search
				</Button>
			</form>
		</search>
	);
}

/** This season or all time: two links, so each board has its own address. */
function BoardSwitch({ board, q }: { board: GuildRankingBoard; q: string }) {
	const tabs: { id: GuildRankingBoard; title: string }[] = [
		{ id: "season", title: "This season" },
		{ id: "all", title: "All time" },
	];
	return (
		<nav aria-label="Ranking" className="flex gap-2">
			{tabs.map((tab) => (
				<ScopeChip
					active={tab.id === board}
					href={boardHref(q, tab.id)}
					key={tab.id}
				>
					{tab.title}
				</ScopeChip>
			))}
		</nav>
	);
}

/** /guilds: the guild leaderboard, with your guild and invites above it. */
export default async function GuildsPage({ searchParams }: Props) {
	const query = await searchParams;
	const q = one(query.q).trim().slice(0, 32);
	const board: GuildRankingBoard =
		one(query.board) === "all" ? "all" : "season";
	const page = Math.min(
		10_000,
		Math.max(1, Number.parseInt(one(query.page), 10) || 1)
	);
	const me = await getMe();
	const [list, mine] = await Promise.all([
		apiGetForPage<PageResult<GuildSummary>>("/api/guilds", {
			board,
			limit: PAGE_SIZE,
			page,
			q: q || undefined,
		}),
		me ? apiGetOrNull<MyGuilds>("/api/guilds/me") : null,
	]);
	const own = mine?.membership?.guild ?? null;
	const ownHref = own ? guildHref(own.tag) : null;
	return (
		<PageContainer className="space-y-6">
			<GuildsNav
				current="board"
				links={{
					board: "/guilds",
					hq: ownHref,
					join: own ? null : "/guilds/discover",
					manage: ownHref ? `${ownHref}/manage` : "/guilds",
					results: ownHref ? `${ownHref}/results` : null,
				}}
			/>
			<PageHeader
				actions={<GuildSearch board={board} q={q} />}
				className="pb-0"
				description={
					board === "all"
						? `Teams of up to ${GUILD_BASE_SEATS} players, ranked by the total XP their members ever earned.`
						: `Teams of up to ${GUILD_BASE_SEATS} players, ranked by this season: members' season XP plus ${formatNumber(SEASON_POINT_XP)} for every weekly contract point.`
				}
				title="Guilds"
			/>
			<MyGuildPanel mine={mine} />
			<section aria-labelledby="guild-board" className="space-y-6">
				<h2
					className={q ? "font-semibold text-lg" : "sr-only"}
					id="guild-board"
				>
					{q ? `Guilds matching "${q}"` : "Leaderboard"}
				</h2>
				<BoardSwitch board={board} q={q} />
				{list.items.length > 0 ? (
					<GuildList
						board={board}
						first={list}
						limit={PAGE_SIZE}
						own={own}
						q={q}
					/>
				) : (
					<NoGuilds board={board} q={q} total={list.total} />
				)}
			</section>
		</PageContainer>
	);
}
