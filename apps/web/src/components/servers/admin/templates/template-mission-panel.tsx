"use client";

import type {
	MissionPool,
	MissionPoolSummary,
} from "@hype/contracts/staff-mission-pools";
import type { ServerTemplate } from "@hype/contracts/staff-server-templates";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@hype/ui/components/select";
import { Spinner } from "@hype/ui/components/spinner";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { Panel, PanelTitle } from "@/components/admin/kit/surface";
import { ConfirmButton } from "@/components/core/confirm-button";
import { ApiError, api, errorMessage } from "@/lib/api-client";
import { countLabel } from "@/lib/format";
import { toast } from "@/lib/toast";

import { LeaveGuard } from "../leave-guard";
import {
	MISSION_POOLS_API,
	missionPoolHref,
	missionPoolListQuery,
	refreshMissionPools,
	useKeepMissionPool,
} from "../mission-pools/mission-queries";
import { LoadError, SkeletonRows } from "../staff-list-parts";
import { missionPoolChange } from "./template-missions";

/** The value of "No pool" in the select: pool ids are never this. */
const NO_POOL = "none";
const NO_POOL_TEXT = "No pool: the one for all servers";

function MissionPoolForm({
	canEdit,
	pools,
	template,
}: {
	canEdit: boolean;
	pools: MissionPoolSummary[];
	template: ServerTemplate;
}) {
	const keep = useKeepMissionPool();
	const queryClient = useQueryClient();
	const now = pools.find((pool) => pool.templateIds.includes(template.id));
	const [picked, setPicked] = useState<string | null>(null);
	const value = picked ?? now?.id ?? NO_POOL;
	const shown = pools.find((pool) => pool.id === value);
	const names = new Map(pools.map((pool) => [pool.id, pool.name]));
	const change = missionPoolChange(
		pools,
		template.id,
		value === NO_POOL ? null : value
	);
	const save = useMutation({
		mutationFn: async () => {
			if (change) {
				const { poolId, places } = change;
				return await api.put<MissionPool>(
					`${MISSION_POOLS_API}/${poolId}/targets`,
					places
				);
			}
			return null;
		},
		onError: (error) => {
			// Load what the other staff member saved, so the next try starts from it.
			if (error instanceof ApiError && error.code === "MISSION_POOL_CHANGED") {
				refreshMissionPools(queryClient);
			}
			toast.error(errorMessage(error, "Could not save the mission pool"));
		},
		onSuccess: async (pool) => {
			if (pool) {
				await keep(pool);
			}
			setPicked(null);
			toast.success("Mission pool saved");
		},
	});
	return (
		<div className="mt-3 space-y-3">
			<Select
				disabled={!canEdit || save.isPending}
				onValueChange={(next) => setPicked(next ? String(next) : NO_POOL)}
				value={value}
			>
				<SelectTrigger aria-label="Mission pool" className="w-full">
					<SelectValue>
						{(id: string) => names.get(id) ?? NO_POOL_TEXT}
					</SelectValue>
				</SelectTrigger>
				<SelectContent>
					<SelectItem value={NO_POOL}>{NO_POOL_TEXT}</SelectItem>
					{pools.map((pool) => (
						<SelectItem key={pool.id} value={pool.id}>
							{pool.name}
						</SelectItem>
					))}
				</SelectContent>
			</Select>
			{shown ? (
				<p className="text-muted-foreground text-sm">
					{countLabel(shown.onCount, "mission")} on. Its missions:{" "}
					<Link
						className="text-foreground underline-offset-4 hover:underline focus-visible:underline"
						href={missionPoolHref(shown.id)}
					>
						{shown.name}
					</Link>
				</p>
			) : null}
			{canEdit ? (
				<ConfirmButton
					busy={save.isPending}
					confirmLabel="Save mission pool"
					description="The servers of this template get the change at their next map change."
					disabled={change === null}
					onConfirm={() => save.mutate()}
					size="default"
					title={`Change the mission pool of ${template.name}?`}
					variant="secondary"
				>
					{save.isPending ? <Spinner /> : null}
					Save mission pool
				</ConfirmButton>
			) : null}
			<LeaveGuard
				description="Your choice of mission pool is not saved and is lost."
				dirty={picked !== null && change !== null}
			/>
		</div>
	);
}

/** The MvM missions the servers of a template play. Saved on its own. */
export function TemplateMissionPanel({
	canEdit,
	template,
}: {
	canEdit: boolean;
	template: ServerTemplate;
}) {
	const pools = useQuery(missionPoolListQuery);
	if (!pools.data) {
		return pools.error ? (
			<LoadError
				error={pools.error}
				onRetry={() => pools.refetch()}
				title="Could not load the mission pools"
			/>
		) : (
			<SkeletonRows className="h-24 rounded-xl" count={1} />
		);
	}
	return (
		<Panel aria-label="Mission pool">
			<PanelTitle
				hint="For Mann vs. Machine maps. A server with a mission pool of its own keeps that one on top."
				title="Mission pool"
			/>
			<MissionPoolForm
				canEdit={canEdit}
				pools={pools.data.items}
				template={template}
			/>
		</Panel>
	);
}
