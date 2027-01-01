"use client";

// The players you blocked (#216), newest first, in Settings → Privacy. Each
// row has Unblock; an unblocked row stays until the list loads again, with
// "Block again", so a wrong tap can be undone.
import { Button } from "@hype/ui/components/button";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";

import { MoreSkeleton } from "@/components/site/load-more";
import { QueryError, QueryView } from "@/components/site/query-state";
import { AuthorAvatar, AuthorLine } from "@/components/social/author";
import {
	type BlockRow,
	useBlockList,
	useBlockStatus,
	useSetBlock,
} from "@/components/social/block-queries";
import { PlayerLink } from "@/components/social/profile-hover";
import { SAMPLE_FOLLOWS } from "@/components/social/social-samples";
import { TimeAgo } from "@/components/social/time-ago";
import { useT } from "@/i18n/provider";

/** Layout only, for the loading skeleton. */
const SAMPLE: BlockRow[] = SAMPLE_FOLLOWS.map(({ player, since }) => ({
	player,
	since,
}));

function Row({ row }: { row: BlockRow }) {
	const t = useT();
	const { player } = row;
	const status = useBlockStatus(player.steamId, { seeded: true });
	const setBlock = useSetBlock(player.steamId, player.name);
	// The list seeds each row's entry; until then the row is blocked.
	const blocked = status.data?.blocked ?? true;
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
				<AuthorLine author={player} stacked />
				<p className="text-muted-foreground text-xs">
					{blocked ? (
						<>
							Blocked <TimeAgo date={row.since} />
						</>
					) : (
						t("Unblocked")
					)}
				</p>
			</div>
			<Button
				aria-label={
					blocked
						? t("Unblock {name}", { name: player.name })
						: t("Block again {name}", { name: player.name })
				}
				busy={setBlock.isPending}
				onClick={() => setBlock.mutate(!blocked)}
				size="sm"
				variant="outline"
			>
				{blocked ? t("Unblock") : t("Block again")}
			</Button>
		</li>
	);
}

export function BlockedPlayersList() {
	const t = useT();
	const list = useBlockList();
	const rows = list.data?.pages.flatMap((page) => page.items) ?? [];
	const moreFailed = list.isFetchNextPageError && !list.isFetchingNextPage;
	return (
		<QueryView
			data={list.data ? rows : undefined}
			empty={
				<Empty className="py-6">
					<EmptyHeader>
						<EmptyTitle>{t("You haven't blocked anyone")}</EmptyTitle>
						<EmptyDescription>
							{t(
								"Block a player from the … menu on their profile, or by right-clicking their name. They show up here."
							)}
						</EmptyDescription>
					</EmptyHeader>
				</Empty>
			}
			error={list.data ? null : list.error}
			errorTitle={t("Couldn't load your blocked players")}
			// A page can come back without rows (deleted accounts) and still have
			// a next one: then "Load more" shows, not the empty state.
			isEmpty={(loaded) => loaded.length === 0 && !list.hasNextPage}
			label={t("Loading blocked players")}
			loading={list.isPending}
			onRetry={() => list.refetch()}
			sample={SAMPLE}
		>
			{(shown) => (
				<div className="py-1">
					<ul className="divide-y">
						{shown.map((row) => (
							<Row key={row.player.steamId} row={row} />
						))}
					</ul>
					{list.isFetchingNextPage ? (
						<div className="pt-3">
							<MoreSkeleton className="h-10 rounded-lg" />
						</div>
					) : null}
					{moreFailed ? (
						<div className="py-3">
							<QueryError
								error={list.error}
								onRetry={() => list.fetchNextPage()}
								title={t("Couldn't load more players")}
							/>
						</div>
					) : null}
					{list.hasNextPage && !list.isFetchingNextPage && !moreFailed ? (
						<div className="flex justify-center py-3">
							<Button
								onClick={() => list.fetchNextPage()}
								size="sm"
								variant="outline"
							>
								{t("Load more")}
							</Button>
						</div>
					) : null}
				</div>
			)}
		</QueryView>
	);
}
