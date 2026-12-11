import type { LfgPartiesResponse } from "@hype/contracts/chat";
import {
	LFG_MODE_OPTIONS,
	LFG_SORT_OPTIONS,
	LFG_VOICE_OPTIONS,
} from "@hype/contracts/chat-lists";
import { pickFilter, pickOption } from "@hype/contracts/list-options";
import { searchWords } from "@hype/contracts/search-words";
import { Button } from "@hype/ui/components/button";
import {
	Empty,
	EmptyContent,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { PlusIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { LfgTable } from "@/components/chat/lfg-table";
import {
	ClearListFilters,
	ListFilter,
	ListSort,
	ListToolbar,
} from "@/components/site/list-controls";
import { ListSearch } from "@/components/site/list-search";
import { NoMatches, SearchSummary } from "@/components/site/list-search-states";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { apiGetForPage } from "@/lib/api";
import type { PageSearchParams } from "@/lib/search-query";
import { listHref, paramOf, searchQueryOf } from "@/lib/search-query";
import { getMe } from "@/lib/session";

export const metadata: Metadata = {
	description: "Look for a party, to play on servers together.",
	title: "Looking for group",
};

const PAGE_SIZE = 50;

/** The list the address asks for: search, sort, filters and position. */
function lfgQuery(params: PageSearchParams) {
	const q = searchQueryOf(params);
	const words = searchWords(q);
	const searching = words.length > 0;
	const sort = pickOption(paramOf(params, "sort"), LFG_SORT_OPTIONS, "newest");
	const mode = pickFilter(paramOf(params, "mode"), LFG_MODE_OPTIONS);
	const voice = pickFilter(paramOf(params, "voice"), LFG_VOICE_OPTIONS);
	const cursor = paramOf(params, "cursor").slice(0, 512) || undefined;
	// The list as shown, without a position (sort, filters and search kept).
	const view = {
		mode,
		q: searching ? q : undefined,
		sort: sort === "newest" ? undefined : sort,
		voice,
	};
	return {
		cursor,
		filtered: Boolean(mode || voice),
		q,
		searching,
		view,
		words,
	};
}

type LfgView = ReturnType<typeof lfgQuery>["view"];

/** The search box, the mode and voice filters and the sort. */
function LfgToolbar({ view }: { view: LfgView }) {
	return (
		<ListToolbar
			search={
				<ListSearch
					label="Search parties"
					placeholder="Search by title, game mode or leader name"
				/>
			}
		>
			<ListFilter
				allLabel="All modes"
				label="Mode"
				options={LFG_MODE_OPTIONS}
				param="mode"
				value={view.mode ?? ""}
			/>
			<ListFilter
				allLabel="Any voice"
				label="Voice"
				options={LFG_VOICE_OPTIONS}
				param="voice"
				value={view.voice ?? ""}
			/>
			<ListSort
				defaultValue="newest"
				options={LFG_SORT_OPTIONS}
				value={view.sort ?? "newest"}
			/>
			<ClearListFilters params={["mode", "voice"]} />
		</ListToolbar>
	);
}

/** No parties at all: an invitation to start one (when signed in). */
function NoParties({ newParty }: { newParty: ReactNode }) {
	return (
		<Empty className="border border-dashed">
			<EmptyHeader>
				<EmptyTitle>No parties found</EmptyTitle>
				<EmptyDescription>Why not create one?</EmptyDescription>
			</EmptyHeader>
			{newParty ? <EmptyContent>{newParty}</EmptyContent> : null}
		</Empty>
	);
}

/** Back to the first page, and on to the next one. */
function LfgPager({
	view,
	cursor,
	nextCursor,
}: {
	view: LfgView;
	cursor: string | undefined;
	nextCursor: string | null | undefined;
}) {
	if (!(cursor || nextCursor)) {
		return null;
	}
	return (
		<div className="mt-3 flex items-center justify-end gap-2">
			{cursor ? (
				<Button
					nativeButton={false}
					render={<Link href={listHref("/lfg", view)} />}
					size="sm"
					variant="outline"
				>
					First page
				</Button>
			) : null}
			{nextCursor ? (
				<Button
					nativeButton={false}
					render={
						<Link href={listHref("/lfg", { ...view, cursor: nextCursor })} />
					}
					size="sm"
					variant="outline"
				>
					More parties
				</Button>
			) : null}
		</div>
	);
}

export default async function LfgPage({
	searchParams,
}: {
	searchParams: Promise<PageSearchParams>;
}) {
	const { cursor, filtered, q, searching, view, words } = lfgQuery(
		await searchParams
	);
	const [{ items, nextCursor, total }, me] = await Promise.all([
		apiGetForPage<LfgPartiesResponse>(
			"/api/chat/lfg",
			{ ...view, cursor, limit: PAGE_SIZE },
			{ callbackURL: "/lfg" }
		),
		getMe(),
	]);
	const newParty = me ? (
		<Button nativeButton={false} render={<Link href="/lfg/new" />} size="sm">
			<PlusIcon /> New party
		</Button>
	) : null;
	let list = <LfgTable parties={items} words={words} />;
	if (items.length === 0) {
		list =
			searching || filtered ? (
				<NoMatches clearHref="/lfg" query={searching ? q : ""} what="parties" />
			) : (
				<NoParties newParty={newParty} />
			);
	}
	return (
		<PageContainer>
			<PageHeader
				actions={newParty}
				description="Parties created in the last 6 hours. Join by adding the leader as a friend on Steam."
				title="Parties"
			/>
			<div className="mb-4 space-y-2">
				<LfgToolbar view={view} />
				{total === undefined ? null : (
					<SearchSummary
						clearHref="/lfg"
						count={total}
						noun={["party", "parties"]}
						query={q}
					/>
				)}
			</div>
			{list}
			<LfgPager cursor={cursor} nextCursor={nextCursor} view={view} />
		</PageContainer>
	);
}
