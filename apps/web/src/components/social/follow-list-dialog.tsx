"use client";

// The Followers and Following lists of a profile, in a dialog with a tab for
// each (like X). Every row says "Follows you" where it applies and has a
// follow button. A friend in their birthday window gets the birthday badge
// and "Send a gift" (the viewer's /birthday-gifts/friends, read once).
import type { BirthdayFriend } from "@hype/contracts/birthday-gifts";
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
import { useMemo } from "react";

import { BirthdayFriendBadge } from "@/components/birthday/gifts/friend-badge";
import { useBirthdayFriends } from "@/components/birthday/gifts/use-birthday-friends";
import { MoreSkeleton } from "@/components/site/load-more";
import { QueryView } from "@/components/site/query-state";
import { PlayerLink } from "@/components/social/profile-hover";
import { useMe } from "@/hooks/use-me";
import { AuthorAvatar, AuthorLine } from "./author";
import { FollowButton, FollowsYouBadge } from "./follow-button";
import { type FollowRow, useFollowList } from "./follow-queries";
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

/** Friends in their birthday window, by SteamID64. */
type BirthdayFriends = ReadonlyMap<string, BirthdayFriend>;

function Row({
	row,
	birthday,
}: {
	row: FollowRow;
	birthday: BirthdayFriend | undefined;
}) {
	const { player } = row;
	const seed = { followedBy: row.followsYou, following: row.following };
	return (
		<li className="flex items-center gap-3 py-2">
			{/* The name next to it is the link that keyboards and readers use. */}
			<PlayerLink
				aria-hidden="true"
				className="shrink-0"
				steamId={player.steamId}
				tabIndex={-1}
			>
				<AuthorAvatar author={player} />
			</PlayerLink>
			<div className="min-w-0 flex-1">
				<AuthorLine author={player} />
				<FollowsYouBadge
					className="block w-fit"
					seed={seed}
					steamId={player.steamId}
				/>
				{birthday ? (
					<div className="mt-1">
						<BirthdayFriendBadge compact friend={birthday} />
					</div>
				) : null}
			</div>
			<FollowButton seed={seed} steamId={player.steamId} />
		</li>
	);
}

function FollowList({
	steamId,
	kind,
	birthdays,
}: {
	steamId: string;
	kind: FollowListKind;
	birthdays: BirthdayFriends;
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
							<Row
								birthday={birthdays.get(row.player.steamId)}
								key={row.player.steamId}
								row={row}
							/>
						))}
					</ul>
					{list.isFetchingNextPage ? (
						<div className="pt-3">
							<MoreSkeleton className="h-10 rounded-lg" />
						</div>
					) : null}
					{list.hasNextPage && !list.isFetchingNextPage ? (
						<div className="flex justify-center pt-3">
							<Button
								onClick={() => list.fetchNextPage()}
								size="sm"
								variant="outline"
							>
								Load more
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
	const me = useMe();
	const friends = useBirthdayFriends({
		enabled: kind !== null && Boolean(me.data),
	});
	const birthdays = useMemo<BirthdayFriends>(
		() => new Map(friends.data?.items.map((f) => [f.steamId, f]) ?? []),
		[friends.data]
	);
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
							<FollowList
								birthdays={birthdays}
								key={kind}
								kind={kind}
								steamId={steamId}
							/>
						</div>
					</>
				) : null}
			</DialogContent>
		</Dialog>
	);
}
