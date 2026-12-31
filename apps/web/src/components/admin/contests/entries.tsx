"use client";

import type {
	Contest,
	ContestEntriesPage,
	ContestEntry,
	ContestRemoved,
} from "@hype/contracts/art-contests-schemas";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import {
	keepPreviousData,
	useMutation,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";

import { Person } from "@/components/admin/kit/person";
import { contestPath } from "@/components/contests/contest-queries";
import { ReasonDialog } from "@/components/core/reason-dialog";
import { QueryState } from "@/components/site/query-state";
import { api, errorMessage } from "@/lib/api-client";
import { countLabel } from "@/lib/format";
import { changeLists } from "@/lib/instant-save";
import { toast } from "@/lib/toast";

import { TableSkeleton } from "../shared";
import { Pager } from "./pager";
import { STAFF_CONTESTS_KEY, STAFF_CONTESTS_PATH } from "./queries";

function EntryRow({
	busy,
	entry,
	onRemove,
	wide,
}: {
	busy: boolean;
	entry: ContestEntry;
	onRemove: (reason: string) => unknown;
	wide: boolean;
}) {
	const { author, picture, title, votes } = entry;
	return (
		<li className="flex flex-col gap-3 rounded-xl bg-tint p-3 sm:flex-row sm:items-center">
			<a
				aria-label={`Open the picture ${title}`}
				className="shrink-0 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring"
				href={picture.url}
				rel="noopener noreferrer"
				target="_blank"
			>
				{/* biome-ignore lint/performance/noImgElement: a player's upload, served from the media storage */}
				<img
					alt=""
					className={cn(
						"rounded-lg bg-card",
						wide
							? "aspect-[16/7] w-full object-cover sm:w-48"
							: "aspect-square w-24 object-contain"
					)}
					height={picture.height}
					loading="lazy"
					src={picture.url}
					width={picture.width}
				/>
			</a>
			<div className="min-w-0 flex-1 space-y-2">
				<p className="break-words font-medium text-sm">{title}</p>
				<Person
					avatar={author.avatar}
					id={author.id}
					name={author.name}
					size="sm"
					steamId={author.steamId}
					sub={votes === null ? undefined : countLabel(votes, "vote")}
				/>
			</div>
			<ReasonDialog
				confirmLabel="Remove"
				description="The picture and its votes leave the contest. The player reads your reason."
				destructive
				onConfirm={onRemove}
				title={`Remove ${title}?`}
				trigger={
					<Button
						aria-label={`Remove ${title}`}
						busy={busy}
						className="h-10 px-4"
						variant="outline"
					/>
				}
			>
				Remove
			</ReasonDialog>
		</li>
	);
}

/** The pictures in one contest, with remove. */
export function ContestEntries({
	contest,
	onPage,
	page,
}: {
	contest: Contest;
	onPage: (page: number) => void;
	page: number;
}) {
	const { id, phase, type } = contest;
	const queryClient = useQueryClient();
	const query = useQuery({
		placeholderData: keepPreviousData,
		queryFn: () =>
			api.get<ContestEntriesPage>(`${contestPath(id)}/entries`, { page }),
		queryKey: [...STAFF_CONTESTS_KEY, id, phase, page],
	});
	const refresh = () =>
		queryClient.invalidateQueries({ queryKey: STAFF_CONTESTS_KEY });
	const remove = useMutation({
		mutationFn: ({ entryId, reason }: { entryId: string; reason: string }) =>
			api.post<ContestRemoved>(
				`${STAFF_CONTESTS_PATH}/entries/${entryId}/remove`,
				{ reason }
			),
		onError: (error) => {
			toast.error(errorMessage(error));
			// The player or other staff may have taken it out already.
			refresh();
		},
		onSuccess: (_answer, { entryId }) => {
			toast.success("Removed. The player was told why.");
			changeLists<ContestEntry>(
				queryClient,
				[...STAFF_CONTESTS_KEY, id],
				(row) => row.id === entryId,
				() => null
			);
			refresh();
		},
	});
	const entries = query.data?.items ?? [];
	return (
		<div className="space-y-3">
			<QueryState
				empty={
					<p className="text-muted-foreground text-sm">
						No pictures on this page.
					</p>
				}
				error={query.data ? null : query.error}
				errorTitle="Couldn't load the entries"
				isEmpty={entries.length === 0}
				loading={query.isPending}
				onRetry={query.refetch}
				skeleton={<TableSkeleton rows={3} />}
			>
				<ul className="grid gap-2">
					{entries.map((entry) => (
						<EntryRow
							busy={remove.isPending}
							entry={entry}
							key={entry.id}
							onRemove={(reason) =>
								remove.mutateAsync({ entryId: entry.id, reason })
							}
							wide={type === "banner"}
						/>
					))}
				</ul>
			</QueryState>
			<Pager onPage={onPage} page={page} pages={query.data?.pages ?? 1} />
		</div>
	);
}
