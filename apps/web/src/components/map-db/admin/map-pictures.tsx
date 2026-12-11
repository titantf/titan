"use client";

import type { MapAdminDetail, MapShotStatus } from "@hype/contracts/maps-admin";
import { MAP_SHOTS_PATCH_MAX } from "@hype/contracts/maps-admin";
import { Button } from "@hype/ui/components/button";
import { CheckIcon, EyeOffIcon, RotateCcwIcon } from "lucide-react";
import { useState } from "react";

import { countLabel } from "@/lib/format";

import { Panel } from "./admin-bits";
import { canBeCover, groupShots } from "./map-admin-logic";
import { ShotTile } from "./shot-tile";
import { ShotUpload } from "./shot-upload";
import type { MapAdminActions } from "./use-map-admin";

const GRID = "grid grid-cols-1 gap-3 min-[480px]:grid-cols-2 xl:grid-cols-3";

/**
 * The map's pictures: the rig's new shots in a review strip (approve, hide),
 * the approved ones with the cover first ("Make cover", hide), an upload slot,
 * and the hidden ones behind a toggle (restore).
 */
export function MapPictures({
	actions,
	detail,
}: {
	actions: Pick<MapAdminActions, "cover" | "shots" | "upload">;
	detail: MapAdminDetail;
}) {
	const groups = groupShots(detail.shots, detail.coverId);
	const [showHidden, setShowHidden] = useState(false);
	const { cover, shots } = actions;
	const busy = shots.isPending || cover.isPending;
	const setStatus = (
		ids: string[],
		status: Exclude<MapShotStatus, "pending">
	) => shots.mutate({ ids, status });
	const hiddenId = `${detail.name}-hidden-shots`;

	return (
		<Panel
			actions={
				<p className="text-muted-foreground text-xs tabular-nums">
					{countLabel(groups.approved.length, "picture")} on the site
				</p>
			}
			id="map-db-pictures"
			title="Pictures"
		>
			{groups.pending.length > 0 ? (
				<section
					aria-labelledby="map-db-review"
					className="space-y-3 rounded-lg bg-brand/12 p-3"
				>
					<div className="flex flex-wrap items-center justify-between gap-2">
						<div>
							<h4 className="font-semibold text-sm" id="map-db-review">
								To review: {groups.pending.length}
							</h4>
							<p className="text-muted-foreground text-xs">
								New from the capture rig. Approve to show them on the map page.
							</p>
						</div>
						<Button
							disabled={busy}
							onClick={() =>
								setStatus(
									groups.pending.slice(0, MAP_SHOTS_PATCH_MAX).map((s) => s.id),
									"approved"
								)
							}
							size="sm"
						>
							<CheckIcon /> Approve all
						</Button>
					</div>
					<ul className="-mx-1 flex snap-x gap-3 overflow-x-auto px-1 pb-1">
						{groups.pending.map((shot) => (
							<ShotTile
								className="w-64 shrink-0 snap-start"
								key={shot.id}
								shot={shot}
							>
								<Button
									disabled={busy}
									onClick={() => setStatus([shot.id], "approved")}
									size="xs"
								>
									Approve
								</Button>
								<Button
									disabled={busy}
									onClick={() => setStatus([shot.id], "hidden")}
									size="xs"
									variant="ghost"
								>
									Hide
								</Button>
							</ShotTile>
						))}
					</ul>
				</section>
			) : null}

			{groups.approved.length === 0 ? (
				<p className="text-muted-foreground text-sm">
					No pictures on the site yet. The map page shows its mode painting
					until one is approved or uploaded.
				</p>
			) : null}
			<ul aria-label="Pictures on the site" className={GRID}>
				{groups.approved.map((shot) => {
					const isCover = shot.id === groups.coverId;
					return (
						<ShotTile isCover={isCover} key={shot.id} shot={shot}>
							{isCover ? (
								<p className="text-muted-foreground text-xs">
									Shown on the map card. Make another the cover to hide this
									one.
								</p>
							) : (
								<>
									{canBeCover(shot) ? (
										<Button
											disabled={busy}
											onClick={() => cover.mutate(shot.id)}
											size="xs"
											variant="outline"
										>
											Make cover
										</Button>
									) : null}
									<Button
										disabled={busy}
										onClick={() => setStatus([shot.id], "hidden")}
										size="xs"
										variant="ghost"
									>
										<EyeOffIcon /> Hide
									</Button>
								</>
							)}
						</ShotTile>
					);
				})}
				<ShotUpload upload={actions.upload} />
			</ul>

			{groups.hidden.length > 0 ? (
				<div className="space-y-3">
					<Button
						aria-controls={hiddenId}
						aria-expanded={showHidden}
						onClick={() => setShowHidden((v) => !v)}
						size="sm"
						variant="ghost"
					>
						{showHidden ? "Hide" : "Show"} hidden pictures (
						{groups.hidden.length})
					</Button>
					{showHidden ? (
						<ul aria-label="Hidden pictures" className={GRID} id={hiddenId}>
							{groups.hidden.map((shot) => (
								<ShotTile dimmed key={shot.id} shot={shot}>
									<Button
										disabled={busy}
										onClick={() => setStatus([shot.id], "approved")}
										size="xs"
										variant="outline"
									>
										<RotateCcwIcon /> Restore
									</Button>
								</ShotTile>
							))}
						</ul>
					) : null}
				</div>
			) : null}
		</Panel>
	);
}
