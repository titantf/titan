"use client";

import { byText } from "@hype/contracts/list-options";
import type { MapAdd, MapAddList } from "@hype/contracts/staff-map-adds";
import { Alert, AlertDescription, AlertTitle } from "@hype/ui/components/alert";
import { useQuery } from "@tanstack/react-query";
import { MapPlusIcon, TriangleAlertIcon } from "lucide-react";
import { useMemo } from "react";

import {
	ListTools,
	NoListMatch,
	useListTools,
} from "@/components/admin/kit/list-tools";
import type {
	ListFilter,
	ListSort,
} from "@/components/admin/kit/list-tools-rows";
import { EmptyState, PanelTitle } from "@/components/admin/kit/surface";
import { countLabel } from "@/lib/format";

import { poolListQuery } from "../map-pools/pool-queries";
import { SponsoredMapsReview } from "../sponsored-maps/sponsored-maps-review";
import { LoadError, SkeletonRows } from "../staff-list-parts";
import { templateListQuery } from "../templates/template-queries";
import { AddMapPanel } from "./add-map-panel";
import { MapAddCard, type MapAddNames } from "./map-add-card";
import { mapAddListQuery } from "./map-add-queries";
import { addState, filesMissing, needsLook } from "./map-add-state";
import { type MapUpload, useMapUpload } from "./use-map-upload";

const FILTERS: readonly ListFilter<MapAdd>[] = [
	{ label: "Being added", match: (add) => add.open, value: "open" },
	{ label: "Needs a look", match: needsLook, value: "look" },
	{
		label: "Done",
		match: (add) => addState(add).label === "Done",
		value: "done",
	},
];
const SORTS: readonly ListSort<MapAdd>[] = [
	{ label: "Newest first", value: "new" },
	{ compare: byText((row) => row.map), label: "Map name", value: "name" },
];
const addText = (add: MapAdd) => `${add.map} ${add.title} ${add.addedBy}`;

/** The names of pools, templates and servers; what is not loaded stays out. */
function useNames(): MapAddNames {
	const pools = useQuery(poolListQuery).data;
	const templates = useQuery(templateListQuery).data;
	return useMemo(
		() => ({
			pools: pools?.items ?? [],
			servers: new Map(pools?.servers.map((server) => [server.id, server])),
			templates: templates?.items ?? [],
		}),
		[pools, templates]
	);
}

function StorageNotice({ list }: { list: MapAddList }) {
	if (list.storageReady && list.uploadsReady) {
		return null;
	}
	return (
		<Alert>
			<TriangleAlertIcon aria-hidden className="text-warning" />
			<AlertTitle>
				{list.storageReady
					? "Uploads are not set up yet"
					: "The download storage is not connected yet"}
			</AlertTitle>
			<AlertDescription>
				{list.storageReady ? null : (
					<p>
						Servers download new maps from it. A map added now waits and goes on
						by itself once the storage is connected.
					</p>
				)}
				{list.uploadsReady ? null : (
					<p>
						There is no storage for uploaded files. A map from the Steam
						Workshop waits too, and goes on by itself once there is.
					</p>
				)}
			</AlertDescription>
		</Alert>
	);
}

function AddedMaps({
	canEdit,
	items,
	total,
	upload,
}: {
	canEdit: boolean;
	items: readonly MapAdd[];
	total: number;
	upload: MapUpload;
}) {
	const names = useNames();
	const { shown, tools } = useListTools({
		filters: FILTERS,
		rows: items,
		sorts: SORTS,
		textOf: addText,
	});
	if (items.length === 0) {
		return (
			<EmptyState
				hint={
					canEdit
						? "Each map you add is listed here, with every step and server."
						: "Each map an admin adds is listed here, with every step and server."
				}
				icon={MapPlusIcon}
				title="No map was added here yet"
			/>
		);
	}
	return (
		<section aria-label="Added maps" className="space-y-3">
			<PanelTitle
				hint={
					items.length < total
						? `The list has ${items.length} of them: the newest, and every one that is not done.`
						: undefined
				}
				title={`${countLabel(total, "map")} added`}
			/>
			<ListTools
				label="Search added maps"
				placeholder="Map or who added it"
				tools={tools}
			/>
			{shown.length === 0 ? (
				<NoListMatch noun="added maps" tools={tools} />
			) : null}
			<ul className="space-y-2">
				{shown.map((add) => (
					<MapAddCard
						add={add}
						canEdit={canEdit}
						// Opens by itself when its files are there and the job begins.
						key={`${add.id}-${filesMissing(add)}`}
						names={names}
						upload={upload}
					/>
				))}
			</ul>
		</section>
	);
}

/** Add a map to the game servers, and follow the ones that were added. */
export function MapAddsView({ canEdit }: { canEdit: boolean }) {
	const list = useQuery(mapAddListQuery);
	const upload = useMapUpload();
	const { data } = list;
	if (!data) {
		return list.error ? (
			<LoadError
				error={list.error}
				onRetry={() => list.refetch()}
				title="Could not load the added maps"
			/>
		) : (
			<SkeletonRows className="h-24 rounded-xl" count={4} />
		);
	}
	return (
		<div className="space-y-5">
			<StorageNotice list={data} />
			{canEdit ? (
				<AddMapPanel upload={upload} uploadsReady={data.uploadsReady} />
			) : null}
			<SponsoredMapsReview canEdit={canEdit} />
			<AddedMaps
				canEdit={canEdit}
				items={data.items}
				total={data.total}
				upload={upload}
			/>
		</div>
	);
}
