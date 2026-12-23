"use client";

import {
	type ListedMission,
	MISSION_POOL_DESCRIPTION_MAX,
	MISSION_POOL_NAME_MAX,
	type MissionPool,
} from "@hype/contracts/staff-mission-pools";
import { Field, FieldLabel } from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";
import { Textarea } from "@hype/ui/components/textarea";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Trash2Icon } from "lucide-react";
import { useRouter } from "next/navigation";

import { useUnsavedGuard } from "@/components/admin/items/use-unsaved-guard";
import { Panel, PanelTitle, StaffPage } from "@/components/admin/kit/surface";
import { ConfirmButton, ConfirmDialog } from "@/components/core/confirm-button";
import { api, errorMessage } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import { BackToMissionPools } from "./back-to-mission-pools";
import {
	MISSION_POOLS_API,
	MISSION_POOLS_HREF,
	missionPoolQuery,
	refreshMissionPools,
} from "./mission-queries";
import { MissionSaveBar } from "./mission-save-bar";
import { MissionVersionsPanel } from "./mission-versions-panel";
import { MissionsPanel } from "./missions-panel";
import { type MissionDraftState, useMissionDraft } from "./use-mission-draft";

const NAME_ID = "mission-pool-name";
const NOTE_ID = "mission-pool-note";

const inUse = ({ forAll, serverIds, templateIds }: MissionPool) =>
	forAll || serverIds.length + templateIds.length > 0;

/** Only for a pool that plays nowhere, like the API. */
function DeletePool({ pool }: { pool: MissionPool }) {
	const router = useRouter();
	const queryClient = useQueryClient();
	const remove = useMutation({
		mutationFn: () =>
			api.delete<{ ok: true }>(`${MISSION_POOLS_API}/${pool.id}`),
		onError: (error) =>
			toast.error(errorMessage(error, "Could not delete the pool")),
		onSuccess: () => {
			toast.success(`Deleted ${pool.name}`);
			refreshMissionPools(queryClient);
			queryClient.removeQueries({
				queryKey: missionPoolQuery(pool.id).queryKey,
			});
			router.replace(MISSION_POOLS_HREF);
		},
	});
	return (
		<ConfirmButton
			confirmLabel="Delete pool"
			description="Its list of missions and its older versions are gone for good."
			destructive
			disabled={remove.isPending}
			onConfirm={() => remove.mutate()}
			size="default"
			title={`Delete ${pool.name}?`}
		>
			<Trash2Icon />
			Delete
		</ConfirmButton>
	);
}

function DetailsPanel({
	canEdit,
	edit,
}: {
	canEdit: boolean;
	edit: MissionDraftState;
}) {
	return (
		<Panel aria-label="Details" className="space-y-4">
			<PanelTitle title="Details" />
			<Field>
				<FieldLabel htmlFor={NAME_ID}>Name</FieldLabel>
				<Input
					autoComplete="off"
					id={NAME_ID}
					maxLength={MISSION_POOL_NAME_MAX}
					onChange={(e) => edit.setDraft({ name: e.target.value })}
					readOnly={!canEdit}
					value={edit.draft.name}
				/>
			</Field>
			<Field>
				<FieldLabel htmlFor={NOTE_ID}>Note for staff</FieldLabel>
				<Textarea
					id={NOTE_ID}
					maxLength={MISSION_POOL_DESCRIPTION_MAX}
					onChange={(e) => edit.setDraft({ description: e.target.value })}
					placeholder={canEdit ? "What this pool is for" : ""}
					readOnly={!canEdit}
					rows={2}
					value={edit.draft.description}
				/>
			</Field>
		</Panel>
	);
}

/** The editor of one mission pool: its missions, details and versions. */
export function MissionPoolEditor({
	canEdit,
	missions,
	pool,
}: {
	canEdit: boolean;
	missions: readonly ListedMission[];
	pool: MissionPool;
}) {
	const edit = useMissionDraft(pool);
	const guard = useUnsavedGuard(edit.dirty);
	return (
		<StaffPage
			actions={
				<>
					<BackToMissionPools />
					{canEdit && !inUse(pool) ? <DeletePool pool={pool} /> : null}
				</>
			}
			className="max-w-6xl"
			description={`Version ${pool.revision}. ${
				canEdit
					? "Servers use what you save from their next map on."
					: "Only admins can change a pool."
			}`}
			title={pool.name}
		>
			<div
				className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]"
				inert={edit.busy}
			>
				<MissionsPanel canEdit={canEdit} edit={edit} missions={missions} />
				<div className="min-w-0 space-y-5">
					<DetailsPanel canEdit={canEdit} edit={edit} />
					<MissionVersionsPanel
						blocked={edit.dirty}
						canEdit={canEdit}
						onRestored={edit.load}
						pool={pool}
					/>
				</div>
			</div>
			{canEdit ? <MissionSaveBar edit={edit} /> : null}
			<ConfirmDialog
				confirmLabel="Leave without saving"
				description="Your changes to this pool are not saved and are lost."
				destructive
				onConfirm={guard.leave}
				onOpenChange={(open) => (open ? undefined : guard.stay())}
				open={guard.pending !== null}
				title="Leave without saving?"
			/>
		</StaffPage>
	);
}
