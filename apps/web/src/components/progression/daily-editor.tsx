"use client";

// Add, edit or copy a daily contract (#1699), a drawer from the bottom on a
// phone. The objective pickers are those of the contract designer, the card
// is the players' own.
import type { DailyContractForEdit } from "@hype/contracts/daily-contracts";
import type { PlayerContractOptions } from "@hype/contracts/player-contracts";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { LoadFailed, Note } from "@/components/events/event-contract-lists";
import { useZonedInput } from "@/hooks/use-zoned-input";
import { api } from "@/lib/api-client";
import { useAttemptKey } from "@/lib/attempt-keys";
import { errorMessage } from "@/lib/error-message";
import { countLabel } from "@/lib/format";
import { toast } from "@/lib/toast";

import { DailyCardPreview } from "./daily-card-preview";
import {
	DAILY_ADMIN,
	type DailyDraft,
	dailyBody,
	dailyProblem,
	newDraft,
	objectiveChanged,
	savedDraft,
} from "./daily-draft";
import { DailyDescription, DailyFields } from "./daily-fields";
import { DailyObjective } from "./daily-objective";

/** The contract the editor opens; null: a new one. */
export type DailySource = { copy: boolean; id: string } | null;

function wordsOf(source: DailySource) {
	if (!source) {
		return { done: "Daily contract added", save: "Add", title: "Add contract" };
	}
	return source.copy
		? { done: "Copy added", save: "Add copy", title: "Copy contract" }
		: { done: "Daily contract saved", save: "Save", title: "Edit contract" };
}

function EditorForm({
	onClose,
	onSaved,
	options,
	saved,
	source,
}: {
	onClose: () => void;
	onSaved: () => void;
	options: PlayerContractOptions;
	saved: DailyContractForEdit | null;
	source: DailySource;
}) {
	const words = wordsOf(source);
	const attempt = useAttemptKey();
	const [start] = useState(() =>
		saved ? savedDraft(saved, options) : newDraft(options.modules)
	);
	const [draft, setDraft] = useState(start);
	const starts = useZonedInput(saved?.startsAt);
	const ends = useZonedInput(saved?.endsAt);
	const dates = { endsAt: ends.iso, startsAt: starts.iso };
	const from = source ? source.id : null;
	const body = dailyBody({ draft, from, start, ...dates });
	// Refused when somebody else changed the contract since it was opened.
	const edit = { ...body, version: saved?.version };
	const problem = dailyProblem(draft, dates);
	const change = (patch: Partial<DailyDraft>) =>
		setDraft((current) => ({ ...current, ...patch }));
	const save = useMutation({
		mutationFn: () => {
			const init = { idempotencyKey: attempt.keyFor(body) };
			return source && !source.copy
				? api.put(`${DAILY_ADMIN}/${source.id}`, edit, init)
				: api.post(DAILY_ADMIN, body, init);
		},
		onError: (error) => {
			attempt.settle(error);
			toast.error(errorMessage(error));
		},
		onSuccess: () => {
			attempt.reset();
			toast.success(words.done);
			onSaved();
		},
	});
	const holders = source?.copy ? 0 : (saved?.holders ?? 0);
	const stale =
		saved !== null &&
		draft.description !== "" &&
		draft.description === start.description &&
		objectiveChanged(draft, start);

	return (
		<>
			<div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
				<div className="min-w-0 space-y-4">
					{holders > 0 ? (
						<Note>
							{countLabel(holders, "player")} will keep the goal, reward and
							time limit they got.
						</Note>
					) : null}
					<DailyObjective
						canKeep={saved !== null && start.task === null}
						draft={draft}
						onChange={change}
						options={options}
					/>
					<DailyDescription draft={draft} onChange={change} stale={stale} />
					<DailyFields
						draft={draft}
						ends={ends}
						onChange={change}
						starts={starts}
					/>
				</div>
				<DailyCardPreview body={body} problem={problem} />
			</div>
			<DialogFooter>
				<Button onClick={onClose} variant="outline">
					Cancel
				</Button>
				<Button
					busy={save.isPending}
					disabled={problem !== null}
					onClick={() => save.mutate()}
				>
					{words.save}
				</Button>
			</DialogFooter>
		</>
	);
}

function LoadedEditor({
	onClose,
	onSaved,
	source,
}: {
	onClose: () => void;
	onSaved: () => void;
	source: DailySource;
}) {
	const optionsQuery = useQuery({
		queryFn: () =>
			api.get<PlayerContractOptions>("/api/player-contracts/options"),
		queryKey: ["player-contracts", "options"],
	});
	// Read again each time it opens, and never under what staff type.
	const savedQuery = useQuery({
		enabled: source !== null,
		gcTime: 0,
		queryFn: () =>
			api.get<DailyContractForEdit>(`${DAILY_ADMIN}/${source?.id}`),
		queryKey: ["progression", "daily-contract", source?.id],
		staleTime: Number.POSITIVE_INFINITY,
	});
	if (optionsQuery.isLoadingError) {
		return <LoadFailed onRetry={() => optionsQuery.refetch()} />;
	}
	if (savedQuery.isLoadingError) {
		return <LoadFailed onRetry={() => savedQuery.refetch()} />;
	}
	const saved = savedQuery.data ?? null;
	if (!optionsQuery.data || (source && !saved)) {
		return <Note>Loading the contract</Note>;
	}
	return (
		<EditorForm
			onClose={onClose}
			onSaved={onSaved}
			options={optionsQuery.data}
			saved={saved}
			source={source}
		/>
	);
}

export function DailyEditorDialog({
	onOpenChange,
	onSaved,
	open,
	source,
}: {
	onOpenChange: (open: boolean) => void;
	onSaved: () => void;
	open: boolean;
	source: DailySource;
}) {
	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent className="sm:max-w-4xl">
				<DialogHeader>
					<DialogTitle>{wordsOf(source).title}</DialogTitle>
					<DialogDescription>
						A daily contract drops for players while they play.
					</DialogDescription>
				</DialogHeader>
				<LoadedEditor
					onClose={() => onOpenChange(false)}
					onSaved={onSaved}
					source={source}
				/>
			</DialogContent>
		</Dialog>
	);
}
