"use client";

import type { MapAdminShot } from "@hype/contracts/maps-admin";
import { cn } from "@hype/ui/lib/utils";
import type { ReactNode } from "react";

import { RelativeTime } from "@/components/site/relative-time";

import { shotCaption } from "./map-admin-logic";

const KIND: Record<MapAdminShot["kind"], string> = {
	overview: "Top-down",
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
				"bg-background flex flex-col overflow-hidden rounded-lg",
				className
			)}
		>
			<div
				className="bg-tint-strong relative aspect-video"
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
					<span className="bg-brand text-brand-foreground absolute top-2 left-2 rounded-md px-1.5 py-0.5 text-xs font-semibold">
						Cover
					</span>
				) : null}
			</div>
			<div className="flex flex-1 flex-col gap-2 p-2.5">
				<div className="min-w-0">
					<p className="truncate text-sm font-medium">{shotCaption(shot)}</p>
					<p className="text-muted-foreground text-xs tabular-nums">
						{KIND[shot.kind]}, {shot.width} x {shot.height},{" "}
						<RelativeTime date={shot.takenAt} withTitle />
					</p>
					{shot.uploadedBy ? (
						<p className="text-muted-foreground truncate text-xs">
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
