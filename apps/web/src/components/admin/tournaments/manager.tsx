"use client";

import { TOURNAMENTS_PATH } from "@hype/contracts/tournaments";
import type {
	StaffTournament,
	StaffTournaments,
	TournamentInput,
} from "@hype/contracts/tournaments-schemas";
import { Button } from "@hype/ui/components/button";
import {
	keepPreviousData,
	useMutation,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";
import { PlusIcon, TrophyIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { useState } from "react";

import { pageNumber } from "@/components/admin/kit/filter-memory";
import { EmptyState } from "@/components/admin/kit/surface";
import {
	IN_PLACE,
	useUrlFilters,
} from "@/components/admin/kit/use-url-filters";
import { QueryState } from "@/components/site/query-state";
import { api, errorMessage } from "@/lib/api-client";
import { changeLists } from "@/lib/instant-save";
import { toast } from "@/lib/toast";

import { Pager } from "../contests/pager";
import { Section, TableSkeleton } from "../shared";
import {
	newTournamentDraft,
	repeatedTournamentDraft,
	savedTournamentDraft,
	type TournamentDraft,
} from "./draft";
import { TournamentRow } from "./tournament-row";

const STAFF_PATH = `${TOURNAMENTS_PATH}/admin`;
const STAFF_KEY = ["tournaments", "staff"] as const;

/** Kept in the address. */
const DEFAULTS = { page: "1" };

/** The most of one reward item for staff who are not root (the server's cap). */
const STAFF_MAX_QUANTITY = 5;
const ROOT_MAX_QUANTITY = 1_000_000;

/* The form loads when it opens. */
const TournamentForm = dynamic(
	() => import("./form").then((m) => m.TournamentForm),
	{ ssr: false }
);

/** What the form is open for. */
interface OpenForm {
	/** What its draft is for: this version, or a new one. */
	about: string;
	/** The tournament it changes; undefined for a new one. */
	id?: string;
	seen: boolean;
	start: TournamentDraft;
	title: string;
	/** What the tournament was when the form opened. */
	version?: string;
}

type Change =
	| { do: "cancel"; id: string; reason: string }
	| { do: "delete"; id: string }
	| { do: "start"; id: string };

const DONE: Record<Change["do"], string> = {
	cancel: "Cancelled.",
	delete: "Deleted.",
	start: "Started. Players can see it.",
};

const send = (change: Change): Promise<unknown> => {
	const path = `${STAFF_PATH}/${change.id}`;
	if (change.do === "delete") {
		return api.delete(path);
	}
	return change.do === "cancel"
		? api.post(`${path}/cancel`, { reason: change.reason })
		: api.post(`${path}/start`, {});
};

/** Every tournament, newest first, with everything staff can do (#108). */
export function TournamentsManager({ isRoot }: { isRoot: boolean }) {
	const queryClient = useQueryClient();
	const [address, setAddress] = useUrlFilters(DEFAULTS, IN_PLACE);
	const page = pageNumber(address.page);
	const [open, setOpen] = useState<OpenForm | null>(null);
	const query = useQuery({
		placeholderData: keepPreviousData,
		queryFn: () => api.get<StaffTournaments>(`${STAFF_PATH}/list`, { page }),
		queryKey: [...STAFF_KEY, page],
	});
	const refresh = () =>
		queryClient.invalidateQueries({ queryKey: ["tournaments"] });
	const failed = (error: unknown) => {
		toast.error(errorMessage(error));
		// A round may have opened, or other staff changed the tournament.
		refresh();
	};
	const save = useMutation({
		mutationFn: ({ id, input }: { id?: string; input: TournamentInput }) =>
			id
				? api.put<StaffTournament>(`${STAFF_PATH}/${id}`, input)
				: api.post<StaffTournament>(STAFF_PATH, input),
		onError: failed,
		onSuccess: ({ status }) => {
			setOpen(null);
			toast.success(
				status === "draft" ? "Saved as a draft." : "Saved. Players can see it."
			);
			refresh();
		},
	});
	const change = useMutation({
		mutationFn: send,
		onError: failed,
		onSuccess: (_, { do: what, id }) => {
			toast.success(DONE[what]);
			if (what === "delete") {
				changeLists<StaffTournament>(
					queryClient,
					STAFF_KEY,
					(row) => row.id === id,
					() => null
				);
			}
			refresh();
		},
	});
	const items = query.data?.items ?? [];
	return (
		<Section
			actions={
				<Button
					className="h-10 px-4"
					onClick={() =>
						setOpen({
							about: "new",
							seen: false,
							start: newTournamentDraft(),
							title: "New tournament",
						})
					}
				>
					<PlusIcon aria-hidden /> New tournament
				</Button>
			}
			description="Newest first. Times are on your own clock."
			title="Tournaments"
		>
			<QueryState
				empty={
					<EmptyState
						hint="A new one starts with the two-week plan of six rounds. You can change everything."
						icon={TrophyIcon}
						title="No tournaments"
					/>
				}
				error={query.data ? null : query.error}
				errorTitle="Couldn't load the tournaments"
				isEmpty={items.length === 0}
				loading={query.isPending}
				onRetry={query.refetch}
				skeleton={<TableSkeleton />}
			>
				<ul className="grid gap-2">
					{items.map((tournament) => {
						const { id, name, status } = tournament;
						return (
							<TournamentRow
								busy={change.isPending}
								key={id}
								onCancel={(reason) =>
									change.mutateAsync({ do: "cancel", id, reason })
								}
								onDelete={() => change.mutate({ do: "delete", id })}
								onEdit={() =>
									setOpen({
										about: `${id}:${tournament.version}`,
										id,
										seen: status !== "draft",
										start: savedTournamentDraft(tournament),
										title: `Edit ${name}`,
										version: tournament.version,
									})
								}
								onRepeat={() =>
									setOpen({
										about: `again:${id}:${tournament.version}`,
										seen: false,
										start: repeatedTournamentDraft(tournament),
										title: `Run ${name} again`,
									})
								}
								onStart={() => change.mutate({ do: "start", id })}
								tournament={tournament}
							/>
						);
					})}
				</ul>
			</QueryState>
			<Pager
				onPage={(next) => setAddress({ page: String(next) })}
				page={page}
				pages={query.data?.pages ?? 1}
			/>
			{open ? (
				<TournamentForm
					about={open.about}
					busy={save.isPending}
					key={open.id ?? "new"}
					maxQuantity={isRoot ? ROOT_MAX_QUANTITY : STAFF_MAX_QUANTITY}
					onClose={() => setOpen(null)}
					onSave={(input, saved) =>
						save.mutate(
							{
								id: open.id,
								input: { ...input, version: open.version },
							},
							{ onSuccess: saved }
						)
					}
					seen={open.seen}
					start={open.start}
					title={open.title}
				/>
			) : null}
		</Section>
	);
}
