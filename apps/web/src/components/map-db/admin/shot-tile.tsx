"use client";

import type { MapAdminShot } from "@hype/contracts/maps-admin";
import { cn } from "@hype/ui/lib/utils";
import type { ReactNode } from "react";

import { RelativeTime } from "@/components/site/relative-time";

import { shotCaption } from "./map-admin-logic";

const KIND: Record<MapAdminShot["kind"], string> = {
	menu: "Map menu picture",
	overview: "Top-down",
	scraped: "Workshop or Wiki",
	spectator: "Spectator camera",
	upload: "Upload",
};

/** One picture with its caption, facts and the buttons for its status. */
export function ShotTile({
	children,
	className,
	dimmed = false,
	isCover = false,
	shot,
}: {
	/** The action buttons. */
	children?: ReactNode;
	className?: string;
	dimmed?: boolean;
	isCover?: boolean;
	shot: MapAdminShot;
}) {
	return (
		<li
			className={cn(
				"flex flex-col overflow-hidden rounded-lg bg-background",
				className
			)}
		>
			<div
				className="relative aspect-video bg-tint-strong"
				style={shot.tint ? { backgroundColor: shot.tint } : undefined}
			>
				{/* biome-ignore lint/performance/noImgElement: R2 media and pending pictures, not optimisable */}
				<img
					alt=""
					className={cn(
						"size-full object-cover",
						dimmed && "opacity-40 grayscale"
					)}
					height={shot.height}
					loading="lazy"
					src={shot.url}
					width={shot.width}
				/>
				{isCover ? (
					<span className="absolute top-2 left-2 rounded-md bg-brand px-1.5 py-0.5 font-semibold text-brand-foreground text-xs">
						Cover
					</span>
				) : null}
			</div>
			<div className="flex flex-1 flex-col gap-2 p-2.5">
				<div className="min-w-0">
					<p className="truncate font-medium text-sm">{shotCaption(shot)}</p>
					<p className="text-muted-foreground text-xs tabular-nums">
						{KIND[shot.kind]}, {shot.width} x {shot.height},{" "}
						<RelativeTime date={shot.takenAt} withTitle />
					</p>
					{shot.uploadedBy ? (
						<p className="truncate text-muted-foreground text-xs">
							Uploaded by {shot.uploadedBy.name}
						</p>
					) : null}
				</div>
				{children ? (
					<div className="mt-auto flex flex-wrap gap-1.5">{children}</div>
				) : null}
			</div>
		</li>
	);
}
