"use client";

import type { MapAdminDetail } from "@hype/contracts/maps-admin";
import type { Route } from "next";
import Link from "next/link";

import { QueryView } from "@/components/site/query-state";

import { MODE_LABEL } from "../mode-meta";
import { NotLiveNote } from "./admin-bits";
import { groupShots, isRouteMissing } from "./map-admin-logic";
import { SAMPLE_MAP_DETAIL } from "./map-admin-sample";
import { MapCapturePanel } from "./map-capture-panel";
import { MapDetailsForm } from "./map-details-form";
import { MapPictures } from "./map-pictures";
import { MapRatingPanel } from "./map-rating-panel";
import type { MapAdminActions } from "./use-map-admin";
import { useMapAdminActions, useMapAdminDetail } from "./use-map-admin";

/** Everything staff can do to one map, from GET /api/admin/maps/:name. */
export function MapAdminEditor({ name, role }: { name: string; role: string }) {
	const detail = useMapAdminDetail(name);
	const actions = useMapAdminActions(name);

	if (isRouteMissing(detail.error)) {
		return <NotLiveNote />;
	}
	return (
		<QueryView
			data={detail.data}
			error={detail.error}
			errorTitle={`Couldn't load ${name}`}
			label={`Loading ${name}`}
			loading={detail.isPending}
			onRetry={() => detail.refetch()}
			sample={SAMPLE_MAP_DETAIL}
		>
			{(d) => <EditorBody actions={actions} d={d} role={role} />}
		</QueryView>
	);
}

function EditorBody({
	actions,
	d,
	role,
}: {
	actions: MapAdminActions;
	d: MapAdminDetail;
	role: string;
}) {
	const cover = d.shots.find(
		(s) => s.id === groupShots(d.shots, d.coverId).coverId
	);
	return (
		<div className="min-w-0 space-y-4">
			<header className="flex items-center gap-4">
				<div
					className="bg-tint-strong aspect-video w-36 shrink-0 overflow-hidden rounded-lg"
					style={cover?.tint ? { backgroundColor: cover.tint } : undefined}
				>
					{cover ? (
						// biome-ignore lint/performance/noImgElement: R2 media, not optimisable
						<img
							alt=""
							className="size-full object-cover"
							height={81}
							src={cover.url}
							width={144}
						/>
					) : null}
				</div>
				<div className="min-w-0 space-y-1">
					<h3 className="font-display truncate text-2xl leading-none font-extrabold uppercase">
						{d.title}
					</h3>
					<p className="text-muted-foreground truncate text-sm">
						{d.name}, {MODE_LABEL[d.mode]}
					</p>
					<Link
						className="text-brand-text text-sm underline-offset-4 hover:underline"
						href={`/maps/${encodeURIComponent(d.name)}` as Route}
					>
						Open the map page
					</Link>
				</div>
			</header>
			<MapPictures actions={actions} detail={d} />
			<div className="grid gap-4 md:grid-cols-2">
				<MapCapturePanel capture={d.capture} run={actions.capture} />
				<MapRatingPanel
					mapName={d.name}
					rating={d.rating}
					reset={actions.resetRatings}
					role={role}
				/>
			</div>
			<MapDetailsForm detail={d} save={actions.save} />
		</div>
	);
}
