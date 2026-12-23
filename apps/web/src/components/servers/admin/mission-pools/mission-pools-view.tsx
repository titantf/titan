"use client";

import { byText } from "@hype/contracts/list-options";
import type {
	MissionPoolSummary,
	MissionTargetRow,
} from "@hype/contracts/staff-mission-pools";
import { Button } from "@hype/ui/components/button";
import { useQuery } from "@tanstack/react-query";
import { ChevronRightIcon, PlusIcon, SwordsIcon } from "lucide-react";
import Link from "next/link";

import {
	ListTools,
	NoListMatch,
	useListTools,
} from "@/components/admin/kit/list-tools";
import {
	byNewest,
	type ListFilter,
	type ListSort,
} from "@/components/admin/kit/list-tools-rows";
import { StatusPill } from "@/components/admin/kit/status-pill";
import { EmptyState, PanelTitle } from "@/components/admin/kit/surface";
import { RelativeTime } from "@/components/site/relative-time";
import { countLabel } from "@/lib/format";

import { LoadError, SkeletonRows, useDialogTarget } from "../staff-list-parts";
import { CreateMissionPoolDialog } from "./create-mission-pool-dialog";
import {
	missionPoolHref,
	missionPoolListQuery,
	missionTargetsQuery,
} from "./mission-queries";
import { placesText } from "./mission-words";

/** A pool with its places in words; null when it plays nowhere. */
interface PoolRow extends MissionPoolSummary {
	places: string | null;
}

const FILTERS: readonly ListFilter<PoolRow>[] = [
	{ label: "In use", match: (row) => row.places !== null, value: "used" },
	{ label: "Not in use", match: (row) => row.places === null, value: "unused" },
];

/** The pool for all servers comes first: the others go on top of it. */
const SORTS: readonly ListSort<PoolRow>[] = [
	{
		compare: (a, b) =>
			Number(b.forAll) - Number(a.forAll) || a.name.localeCompare(b.name),
		label: "All servers first",
		value: "all",
	},
	{ compare: byText((row) => row.name), label: "Name", value: "name" },
	{
		compare: (a, b) => byNewest(a.updatedAt, b.updatedAt),
		label: "Saved last",
		value: "saved",
	},
	{
		compare: (a, b) => b.entryCount - a.entryCount,
		label: "Most missions",
		value: "missions",
	},
];

const poolText = ({ description, name, places }: PoolRow) =>
	`${name} ${description} ${places ?? ""}`;

function PoolCard({ pool }: { pool: PoolRow }) {
	return (
		<li>
			<Link
				className="flex items-center gap-3 rounded-xl bg-card p-4 outline-none transition-colors hover:bg-tint-strong focus-visible:ring-2 focus-visible:ring-ring"
				href={missionPoolHref(pool.id)}
			>
				<div className="min-w-0 flex-1 space-y-1">
					<p className="break-words font-semibold">{pool.name}</p>
					{pool.description ? (
						<p className="line-clamp-2 text-muted-foreground text-sm">
							{pool.description}
						</p>
					) : null}
					{pool.places ? (
						<p className="break-words text-sm">Plays on {pool.places}</p>
					) : null}
					<p className="text-muted-foreground text-sm tabular-nums">
						{pool.onCount} of {countLabel(pool.entryCount, "mission")} on,
						version {pool.revision}
						{pool.updatedAt ? (
							<>
								, saved <RelativeTime date={pool.updatedAt} />
							</>
						) : null}
					</p>
				</div>
				<StatusPill tone={pool.places ? "good" : "neutral"}>
					{pool.places ? "In use" : "Not in use"}
				</StatusPill>
				<ChevronRightIcon
					aria-hidden
					className="size-4 shrink-0 text-muted-foreground"
				/>
			</Link>
		</li>
	);
}

function PoolList({
	canEdit,
	pools,
	targets,
}: {
	canEdit: boolean;
	pools: readonly MissionPoolSummary[];
	targets: readonly MissionTargetRow[];
}) {
	const creating = useDialogTarget<true>();
	const { shown, tools } = useListTools({
		filters: FILTERS,
		rows: pools.map((pool) => ({ ...pool, places: placesText(pool, targets) })),
		sorts: SORTS,
		textOf: poolText,
	});
	const create = canEdit ? (
		<Button onClick={() => creating.show(true)}>
			<PlusIcon data-icon="inline-start" />
			New pool
		</Button>
	) : null;
	return (
		<>
			{pools.length > 0 ? (
				<>
					<PanelTitle
						actions={create}
						hint="A server starts from the pool for all servers. The pool of its template goes on top, then its own. A map with nothing on plays every mission installed there."
						title={countLabel(pools.length, "pool")}
					/>
					<ListTools
						label="Search mission pools"
						placeholder="Name, note or server"
						tools={tools}
					/>
					{shown.length === 0 ? (
						<NoListMatch noun="mission pools" tools={tools} />
					) : null}
					<ul aria-label="Mission pools" className="space-y-2">
						{shown.map((pool) => (
							<PoolCard key={pool.id} pool={pool} />
						))}
					</ul>
				</>
			) : (
				<EmptyState
					action={create}
					hint={
						canEdit
							? "Servers play every mission they have installed until a pool plays on them."
							: "An admin makes the pools. Servers play every mission they have installed until then."
					}
					icon={SwordsIcon}
					title="No mission pools yet"
				/>
			)}
			{canEdit ? (
				<CreateMissionPoolDialog
					key={creating.id}
					onOpenChange={creating.setOpen}
					open={creating.open}
					pools={pools}
				/>
			) : null}
		</>
	);
}

/** Every mission pool, and where each one plays. */
export function MissionPoolsView({ canEdit }: { canEdit: boolean }) {
	const pools = useQuery(missionPoolListQuery);
	const targets = useQuery(missionTargetsQuery);
	const failed = [pools, targets].find((q) => q.error && !q.data);
	if (!(pools.data && targets.data)) {
		return failed ? (
			<LoadError
				error={failed.error}
				onRetry={() => failed.refetch()}
				title="Could not load the mission pools"
			/>
		) : (
			<SkeletonRows className="h-24 rounded-xl" count={4} />
		);
	}
	return (
		<div className="space-y-5">
			<PoolList
				canEdit={canEdit}
				pools={pools.data.items}
				targets={targets.data.items}
			/>
		</div>
	);
}
