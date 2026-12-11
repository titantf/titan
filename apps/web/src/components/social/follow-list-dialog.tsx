"use client";

// The Followers and Following lists of a profile, in a dialog with a tab for
// each (like X). Every row says "Follows you" where it applies and has a
// follow button.
import type { FollowListKind } from "@hype/contracts/follows";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { Tabs, TabsList, TabsTrigger } from "@hype/ui/components/tabs";
import Link from "next/link";

import { QueryView } from "@/components/site/query-state";

import { AuthorAvatar, AuthorLine, profileHref } from "./author";
import { FollowButton, FollowsYouBadge } from "./follow-button";
import type { FollowRow } from "./follow-queries";
import { useFollowList } from "./follow-queries";
import { SAMPLE_FOLLOWS } from "./social-samples";

const TABS: { label: string; value: FollowListKind }[] = [
	{ label: "Followers", value: "followers" },
	{ label: "Following", value: "following" },
];

const EMPTY: Record<FollowListKind, { text: string; title: string }> = {
	followers: {
		text: "When someone follows this player, they show up here.",
		title: "No followers yet",
	},
	following: {
		text: "Players this player follows show up here.",
		title: "Not following anyone yet",
	},
};

function Row({ row }: { row: FollowRow }) {
	const { player } = row;
	const seed = { followedBy: row.followsYou, following: row.following };
	return (
		<li className="flex items-center gap-3 py-2">
			{/* The name next to it is the link that keyboards and readers use. */}
			<Link
				aria-hidden="true"
				className="shrink-0"
				href={profileHref(player.steamId)}
				prefetch={false}
				tabIndex={-1}
			>
				<AuthorAvatar author={player} />
			</Link>
			<div className="min-w-0 flex-1">
				<AuthorLine author={player} />
				<FollowsYouBadge
					className="block w-fit"
					seed={seed}
					steamId={player.steamId}
				/>
			</div>
			<FollowButton seed={seed} steamId={player.steamId} />
		</li>
	);
}

function FollowList({
	steamId,
	kind,
}: {
	steamId: string;
	kind: FollowListKind;
}) {
	const list = useFollowList(steamId, kind, true);
	const rows = list.data?.pages.flatMap((page) => page.items) ?? [];
	return (
		<QueryView
			data={list.data ? rows : undefined}
			empty={
				<Empty>
					<EmptyHeader>
						<EmptyTitle>{EMPTY[kind].title}</EmptyTitle>
						<EmptyDescription>{EMPTY[kind].text}</EmptyDescription>
					</EmptyHeader>
				</Empty>
			}
			error={list.data ? null : list.error}
			errorTitle="Couldn't load this list"
			// A page can come back without rows (deleted accounts) and still have
			// a next one: then "Load more" shows, not the empty state.
			isEmpty={(loaded) => loaded.length === 0 && !list.hasNextPage}
			label="Loading players"
			loading={list.isPending}
			onRetry={() => list.refetch()}
			sample={SAMPLE_FOLLOWS}
		>
			{(shown) => (
				<>
					<ul className="divide-y">
						{shown.map((row) => (
							<Row key={row.player.steamId} row={row} />
						))}
					</ul>
					{list.hasNextPage ? (
						<div className="flex justify-center pt-3">
							<Button
								disabled={list.isFetchingNextPage}
								onClick={() => list.fetchNextPage()}
								size="sm"
								variant="outline"
							>
								{list.isFetchingNextPage ? "Loading…" : "Load more"}
							</Button>
						</div>
					) : null}
				</>
			)}
		</QueryView>
	);
}

/**
 * Open while `kind` is set; the tabs switch between the two lists. A row leads
 * to another profile: the profile page keys the counts line by player, so the
 * dialog closes when that page arrives.
 */
export function FollowListDialog({
	steamId,
	name,
	kind,
	onKindChange,
}: {
	steamId: string;
	name: string;
	kind: FollowListKind | null;
	onKindChange: (kind: FollowListKind | null) => void;
}) {
	const close = () => onKindChange(null);
	return (
		<Dialog
			onOpenChange={(open) => {
				if (!open) {
					close();
				}
			}}
			open={kind !== null}
		>
			<DialogContent className="content-start gap-2 sm:max-w-md">
				<DialogHeader>
					<DialogTitle className="truncate pr-8">{name}</DialogTitle>
					<DialogDescription className="sr-only">
						Players who follow {name}, and players {name} follows.
					</DialogDescription>
				</DialogHeader>
				{kind ? (
					<>
						<Tabs
							onValueChange={(next) => onKindChange(next as FollowListKind)}
							value={kind}
						>
							<TabsList
								aria-label="Followers or following"
								className="w-full"
								variant="line"
							>
								{TABS.map((tab) => (
									<TabsTrigger key={tab.value} value={tab.value}>
										{tab.label}
									</TabsTrigger>
								))}
							</TabsList>
						</Tabs>
						<div className="min-h-64">
							<FollowList key={kind} kind={kind} steamId={steamId} />
						</div>
					</>
				) : null}
			</DialogContent>
		</Dialog>
	);
}
