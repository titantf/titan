"use client";

import {
	CONTEST_TYPE_LABEL,
	CONTESTS_PATH,
	type ContestPhase,
} from "@hype/contracts/art-contests";
import type {
	Contest,
	ContestDetail,
	ContestInput,
	ContestRemoved,
	ContestsPage,
} from "@hype/contracts/art-contests-schemas";
import { Button } from "@hype/ui/components/button";
import {
	keepPreviousData,
	useMutation,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";
import { PaletteIcon, PlusIcon } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useState } from "react";

import { pageNumber } from "@/components/admin/kit/filter-memory";
import { StatusPill, type Tone } from "@/components/admin/kit/status-pill";
import { EmptyState } from "@/components/admin/kit/surface";
import {
	IN_PLACE,
	useUrlFilters,
} from "@/components/admin/kit/use-url-filters";
import { ConfirmButton } from "@/components/core/confirm-button";
import { QueryState } from "@/components/site/query-state";
import { api, errorMessage } from "@/lib/api-client";
import { countLabel } from "@/lib/format";
import { changeLists } from "@/lib/instant-save";
import { toast } from "@/lib/toast";
import { formatViewerDateTime } from "@/lib/utc";

import { Section, TableSkeleton } from "../shared";
import { ContestEntries } from "./entries";
import { Pager } from "./pager";
import { STAFF_CONTESTS_KEY, STAFF_CONTESTS_PATH } from "./queries";
import { ContestResult } from "./winner";

/* The form loads when it opens. */
const ContestForm = dynamic(() => import("./form").then((m) => m.ContestForm), {
	ssr: false,
});

/**
 * Kept in the address: the page of the list, the contest whose entries are
 * open and the page of those.
 */
const DEFAULTS = { contest: "", "contests-page": "1", "entries-page": "1" };

const PHASES: Record<ContestPhase, { label: string; tone: Tone }> = {
	finished: { label: "Finished", tone: "neutral" },
	submissions: { label: "Pictures open", tone: "good" },
	upcoming: { label: "Not open yet", tone: "accent" },
	voting: { label: "Voting", tone: "good" },
};

/** The phase; a finished contest whose winner is not confirmed waits. */
function statusOf({ phase, winner }: Contest): { label: string; tone: Tone } {
	return winner && !winner.confirmedAt
		? { label: "Winner to confirm", tone: "wait" }
		: PHASES[phase];
}

function ContestRow({
	busy,
	canConfirm,
	contest,
	entriesPage,
	onDelete,
	onEdit,
	onEntriesPage,
	onShowEntries,
	showEntries,
}: {
	busy: boolean;
	canConfirm: boolean;
	contest: Contest;
	entriesPage: number;
	onDelete: () => void;
	onEdit: () => void;
	onEntriesPage: (page: number) => void;
	onShowEntries: (show: boolean) => void;
	showEntries: boolean;
}) {
	const { entries, id, phase, title, type } = contest;
	const { label, tone } = statusOf(contest);
	const finished = phase === "finished";
	return (
		<li className="grid gap-3 rounded-2xl bg-card p-4">
			<div className="flex flex-wrap items-center gap-2">
				<h3 className="break-words font-medium text-sm">{title}</h3>
				<StatusPill tone={tone}>{label}</StatusPill>
				<span className="text-muted-foreground text-xs">
					{CONTEST_TYPE_LABEL[type]}, {countLabel(entries, "entry", "entries")}
				</span>
			</div>
			<div className="space-y-1 text-muted-foreground text-xs">
				<p>Pictures open {formatViewerDateTime(contest.submissionsStartAt)}</p>
				<p>
					Voting {formatViewerDateTime(contest.votingStartsAt)} to{" "}
					{formatViewerDateTime(contest.votingEndsAt)}
				</p>
			</div>
			{finished ? (
				<ContestResult canConfirm={canConfirm} contest={contest} />
			) : null}
			<div className="flex flex-wrap items-center gap-2">
				{finished ? null : (
					<Button
						aria-label={`Edit ${title}`}
						className="h-10 px-4"
						onClick={onEdit}
						variant="secondary"
					>
						Edit
					</Button>
				)}
				{entries > 0 ? (
					<Button
						aria-expanded={showEntries}
						className="h-10 px-4"
						onClick={() => onShowEntries(!showEntries)}
						variant="secondary"
					>
						{showEntries ? "Hide entries" : "Show entries"}
					</Button>
				) : null}
				<Button
					className="h-10 px-4"
					nativeButton={false}
					render={<Link href={`/contests/${id}`} />}
					variant="outline"
				>
					Open page
				</Button>
				{entries === 0 ? (
					<ConfirmButton
						busy={busy}
						className="h-10 px-4"
						confirmLabel="Delete"
						description="It leaves the site for good. A contest somebody entered can't be deleted."
						destructive
						label={`Delete ${title}`}
						onConfirm={onDelete}
						size="default"
						title={`Delete ${title}?`}
						variant="outline"
					>
						Delete
					</ConfirmButton>
				) : null}
			</div>
			{showEntries && entries > 0 ? (
				<ContestEntries
					contest={contest}
					onPage={onEntriesPage}
					page={entriesPage}
				/>
			) : null}
		</li>
	);
}

/** Every art contest, newest first, with everything staff can do (#404). */
export function ContestsManager({ canConfirm }: { canConfirm: boolean }) {
	const queryClient = useQueryClient();
	const [address, setAddress] = useUrlFilters(DEFAULTS, IN_PLACE);
	const page = pageNumber(address["contests-page"]);
	/** The contest in the form, "new" for an empty one, null while it is shut. */
	const [open, setOpen] = useState<Contest | "new" | null>(null);
	const query = useQuery({
		placeholderData: keepPreviousData,
		queryFn: () => api.get<ContestsPage>(CONTESTS_PATH, { page }),
		queryKey: [...STAFF_CONTESTS_KEY, "list", page],
	});
	const done = (message: string) => {
		toast.success(message);
		queryClient.invalidateQueries({ queryKey: STAFF_CONTESTS_KEY });
	};
	const failed = (error: unknown) => {
		toast.error(errorMessage(error));
		// Its phase may have changed, or other staff changed the contest.
		queryClient.invalidateQueries({ queryKey: STAFF_CONTESTS_KEY });
	};
	const save = useMutation({
		mutationFn: ({ id, input }: { id?: string; input: ContestInput }) =>
			id
				? api.put<ContestDetail>(`${STAFF_CONTESTS_PATH}/${id}`, input)
				: api.post<ContestDetail>(STAFF_CONTESTS_PATH, input),
		onError: failed,
		onSuccess: () => {
			setOpen(null);
			done("Saved. Players can see it.");
		},
	});
	const remove = useMutation({
		mutationFn: (id: string) =>
			api.delete<ContestRemoved>(`${STAFF_CONTESTS_PATH}/${id}`),
		onError: failed,
		onSuccess: (_answer, id) => {
			changeLists<Contest>(
				queryClient,
				[...STAFF_CONTESTS_KEY, "list"],
				(row) => row.id === id,
				() => null
			);
			done("Deleted.");
		},
	});
	const items = query.data?.items ?? [];
	const editing = open === "new" || open === null ? undefined : open;
	return (
		<Section
			actions={
				<Button className="h-10 px-4" onClick={() => setOpen("new")}>
					<PlusIcon aria-hidden /> New contest
				</Button>
			}
			description="Newest first. Times are on your own clock."
			title="Contests"
		>
			<QueryState
				empty={
					<EmptyState
						hint="Set one up with a type, a title and its dates."
						icon={PaletteIcon}
						title="No contests"
					/>
				}
				error={query.data ? null : query.error}
				errorTitle="Couldn't load the contests"
				isEmpty={items.length === 0}
				loading={query.isPending}
				onRetry={query.refetch}
				skeleton={<TableSkeleton />}
			>
				<ul className="grid gap-2">
					{items.map((contest) => (
						<ContestRow
							busy={remove.isPending}
							canConfirm={canConfirm}
							contest={contest}
							entriesPage={pageNumber(address["entries-page"])}
							key={contest.id}
							onDelete={() => remove.mutate(contest.id)}
							onEdit={() => setOpen(contest)}
							onEntriesPage={(next) =>
								setAddress({ "entries-page": String(next) })
							}
							onShowEntries={(show) =>
								setAddress({
									contest: show ? contest.id : "",
									"entries-page": "1",
								})
							}
							showEntries={address.contest === contest.id}
						/>
					))}
				</ul>
			</QueryState>
			<Pager
				onPage={(next) =>
					setAddress({
						contest: "",
						"contests-page": String(next),
						"entries-page": "1",
					})
				}
				page={page}
				pages={query.data?.pages ?? 1}
			/>
			{open ? (
				<ContestForm
					busy={save.isPending}
					contest={editing}
					key={editing?.id ?? "new"}
					onClose={() => setOpen(null)}
					onSave={(input, saved) =>
						save.mutate(
							{
								id: editing?.id,
								input: { ...input, version: editing?.version },
							},
							{ onSuccess: saved }
						)
					}
				/>
			) : null}
		</Section>
	);
}
