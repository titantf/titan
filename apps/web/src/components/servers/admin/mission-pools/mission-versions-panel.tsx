"use client";

import {
	MISSION_POOL_VERSIONS_KEPT,
	type MissionPool,
	type MissionPoolVersion,
} from "@hype/contracts/staff-mission-pools";
import { Button } from "@hype/ui/components/button";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Undo2Icon } from "lucide-react";
import { useState } from "react";

import { StaffTime } from "@/components/admin/kit/staff-time";
import { StatusPill } from "@/components/admin/kit/status-pill";
import { Panel, PanelTitle } from "@/components/admin/kit/surface";
import { ConfirmButton } from "@/components/core/confirm-button";
import { api, errorMessage } from "@/lib/api-client";
import { countLabel } from "@/lib/format";
import { toast } from "@/lib/toast";

import { LoadError, SkeletonRows } from "../staff-list-parts";
import {
	MISSION_POOLS_API,
	missionVersionsQuery,
	useKeepMissionPool,
} from "./mission-queries";

/** Versions shown before "Show all". */
const FIRST = 5;

function VersionRow({
	blocked,
	canEdit,
	current,
	onRestore,
	version,
}: {
	blocked: boolean;
	canEdit: boolean;
	current: boolean;
	onRestore: () => void;
	version: MissionPoolVersion;
}) {
	const name = `version ${version.revision}`;
	return (
		<li className="space-y-1 py-3">
			<div className="flex items-start justify-between gap-3">
				<div className="min-w-0 text-sm">
					<p className="font-medium tabular-nums">
						Version {version.revision},{" "}
						{countLabel(version.entryCount, "mission")}
					</p>
					<p className="break-words text-muted-foreground">{version.change}</p>
				</div>
				{current ? <StatusPill tone="good">Current</StatusPill> : null}
				{canEdit && !current ? (
					<ConfirmButton
						confirmLabel="Go back"
						description={`The name, note and missions of ${name} are saved as a new version. Servers with this pool change at their next map. The versions after it stay in this list.`}
						disabled={blocked}
						label={`Go back to ${name}`}
						onConfirm={onRestore}
						title={`Go back to ${name}?`}
					>
						<Undo2Icon />
						Go back
					</ConfirmButton>
				) : null}
			</div>
			<StaffTime
				className="text-muted-foreground text-xs"
				date={version.createdAt}
				empty="No date"
			/>
		</li>
	);
}

/** The saved versions of a pool, newest first, with a way back to each. */
export function MissionVersionsPanel({
	blocked,
	canEdit,
	onRestored,
	pool,
}: {
	/** There are unsaved changes: going back would drop them without a word. */
	blocked: boolean;
	canEdit: boolean;
	onRestored: (pool: MissionPool) => void;
	pool: MissionPool;
}) {
	const keep = useKeepMissionPool();
	const [all, setAll] = useState(false);
	const versions = useQuery(missionVersionsQuery(pool.id));
	const restore = useMutation({
		mutationFn: (version: number) =>
			api.post<MissionPool>(`${MISSION_POOLS_API}/${pool.id}/restore`, {
				revision: pool.revision,
				version,
			}),
		onError: (error) =>
			toast.error(errorMessage(error, "Could not go back to that version")),
		onSuccess: (saved, version) => {
			onRestored(saved);
			keep(saved);
			toast.success(`Back to version ${version}`);
		},
	});
	if (!versions.data) {
		return versions.error ? (
			<LoadError
				error={versions.error}
				onRetry={() => versions.refetch()}
				title="Could not load the versions"
			/>
		) : (
			<SkeletonRows className="h-20 rounded-xl" count={3} />
		);
	}
	const { items } = versions.data;
	return (
		<Panel aria-label="Versions">
			<PanelTitle
				hint={
					blocked && canEdit
						? "Save or discard your changes before you go back."
						: `The last ${MISSION_POOL_VERSIONS_KEPT} saves are kept.`
				}
				title="Versions"
			/>
			<ul className="mt-1">
				{items.slice(0, all ? items.length : FIRST).map((version) => (
					<VersionRow
						blocked={blocked || restore.isPending}
						canEdit={canEdit}
						current={version.revision === pool.revision}
						key={version.revision}
						onRestore={() => restore.mutate(version.revision)}
						version={version}
					/>
				))}
			</ul>
			{items.length > FIRST && !all ? (
				<Button onClick={() => setAll(true)} size="sm" variant="outline">
					Show all {items.length}
				</Button>
			) : null}
		</Panel>
	);
}
