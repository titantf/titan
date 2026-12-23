"use client";

import type {
	MissionPool,
	MissionPoolCheck,
	MissionPoolContent,
	MissionPoolEntry,
	MissionWarning,
} from "@hype/contracts/staff-mission-pools";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";

import { ApiError, api, errorMessage } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import { draftChanges, draftOf, draftProblem } from "./mission-draft";
import {
	MISSION_POOLS_API,
	missionPoolQuery,
	useKeepMissionPool,
} from "./mission-queries";

/** What the check before a save came back with. */
export interface CheckAnswer {
	/** The check itself did not work. */
	error: string | null;
	open: boolean;
	warnings: MissionWarning[];
}

/**
 * The edit of one pool. `pool` is the newest saved version known to the page:
 * without unsaved changes the editor follows it; with unsaved changes they
 * stay, and `outdated` says somebody else saved in between.
 */
export function useMissionDraft(pool: MissionPool) {
	const keep = useKeepMissionPool();
	const queryClient = useQueryClient();
	const [base, setBase] = useState(pool);
	const [draft, setDraft] = useState<MissionPoolContent>(() => draftOf(pool));
	const [refused, setRefused] = useState(false);
	const [answer, setAnswer] = useState<CheckAnswer | null>(null);
	const changes = useMemo(
		() => draftChanges(draft, draftOf(base)),
		[draft, base]
	);
	const changed = Object.keys(changes) as (keyof MissionPoolContent)[];
	const dirty = changed.length > 0;

	const load = (next: MissionPool) => {
		setBase(next);
		setDraft(draftOf(next));
		setRefused(false);
	};
	if (pool.revision > base.revision && !dirty) {
		load(pool);
	}

	const store = useMutation({
		mutationFn: () =>
			api.patch<MissionPool>(`${MISSION_POOLS_API}/${base.id}`, {
				...changes,
				revision: base.revision,
			}),
		onError: (error) => {
			if (error instanceof ApiError && error.code === "MISSION_POOL_CHANGED") {
				setRefused(true);
				// So that Discard loads the newer version.
				queryClient.invalidateQueries({
					queryKey: missionPoolQuery(base.id).queryKey,
				});
				return;
			}
			toast.error(errorMessage(error, "Could not save the pool"));
		},
		onSuccess: (saved) => {
			load(saved);
			keep(saved);
			toast.success(`Saved ${saved.name}`);
		},
	});
	const check = useMutation({
		mutationFn: (entries: MissionPoolEntry[]) =>
			api.post<MissionPoolCheck>(`${MISSION_POOLS_API}/check`, {
				entries,
				forAll: pool.forAll,
				poolId: pool.id,
				serverIds: pool.serverIds,
				templateIds: pool.templateIds,
			}),
		onError: (error) =>
			setAnswer({
				error: errorMessage(error, "The check did not work."),
				open: true,
				warnings: [],
			}),
		onSuccess: ({ warnings }) => {
			if (warnings.length > 0) {
				setAnswer({ error: null, open: true, warnings });
			} else {
				store.mutate();
			}
		},
	});

	return {
		answer,
		/** The check or the save is on its way: no edits until it is done. */
		busy: check.isPending || store.isPending,
		changed,
		checking: check.isPending,
		closeAnswer: () =>
			setAnswer((old) => (old ? { ...old, open: false } : old)),
		dirty,
		discard: () => load(pool),
		draft,
		/** Replace the editor's content: after a restore. */
		load,
		outdated: refused || (dirty && pool.revision > base.revision),
		problem: dirty ? draftProblem(draft) : null,
		/** Checks changed missions first; warnings wait for `saveAnyway`. */
		save: () =>
			changes.entries ? check.mutate(changes.entries) : store.mutate(),
		saveAnyway: () => store.mutate(),
		setDraft: (patch: Partial<MissionPoolContent>) =>
			setDraft((old) => ({ ...old, ...patch })),
	};
}

export type MissionDraftState = ReturnType<typeof useMissionDraft>;
