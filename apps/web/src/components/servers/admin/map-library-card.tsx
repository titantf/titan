"use client";

import { mapPrefix } from "@hype/contracts/staff-maps-commands";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { PencilIcon, Trash2Icon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useState } from "react";

import { StaffTime } from "@/components/admin/kit/staff-time";

import type { NewMapItem } from "../types";

/**
 * A map's picture, or a filled block with the map prefix ("MVM", "CP") when
 * it has none or the image does not load.
 */
export function MapThumb({
	map,
	url,
	className,
}: {
	map: string;
	url: string;
	className?: string;
}) {
	const [failedUrl, setFailedUrl] = useState("");
	if (url && failedUrl !== url) {
		return (
			// biome-ignore lint/performance/noImgElement: thumbnails live on any https host staff choose
			<img
				alt=""
				className={cn("aspect-video w-full bg-tint object-cover", className)}
				height={180}
				loading="lazy"
				ref={(img) => {
					// A load error is no user interaction, so it is listened for
					// here; it may also have failed before the ref ran.
					if (!img) {
						return;
					}
					const fail = () => setFailedUrl(url);
					if (img.complete && img.naturalWidth === 0) {
						fail();
					}
					img.addEventListener("error", fail);
					return () => img.removeEventListener("error", fail);
				}}
				src={url}
				width={320}
			/>
		);
	}
	return (
		<div
			className={cn(
				"flex aspect-video w-full items-center justify-center bg-tint-strong",
				className
			)}
		>
			<span className="font-display font-extrabold text-2xl text-muted-foreground uppercase">
				{mapPrefix(map)}
			</span>
		</div>
	);
}

/** One map of the library as staff see it: picture, name, added date, edit and delete. */
export function MapLibraryCard({
	item,
	canEdit,
	onEdit,
	onDelete,
}: {
	item: NewMapItem;
	canEdit: boolean;
	onEdit: () => void;
	onDelete: () => void;
}) {
	return (
		<li className="flex flex-col overflow-hidden rounded-xl bg-card">
			<MapThumb map={item.map} url={item.thumbnailUrl} />
			<div className="flex items-start justify-between gap-2 p-3">
				<div className="min-w-0">
					<Link
						className="block truncate font-semibold text-sm tabular-nums underline-offset-4 hover:underline"
						href={`/maps/${encodeURIComponent(item.map)}` as Route}
						title={item.map}
					>
						{item.map}
					</Link>
					<div className="flex items-baseline gap-1 text-muted-foreground text-xs">
						<span>Added</span>
						<StaffTime
							date={item.addedAt}
							dateOnly
							empty="on an unknown date"
							relative={false}
						/>
					</div>
				</div>
				{canEdit ? (
					<div className="flex shrink-0 gap-1">
						<Button
							aria-label={`Edit ${item.map}`}
							onClick={onEdit}
							size="icon-sm"
							variant="ghost"
						>
							<PencilIcon />
						</Button>
						<Button
							aria-label={`Delete ${item.map}`}
							onClick={onDelete}
							size="icon-sm"
							variant="ghost"
						>
							<Trash2Icon />
						</Button>
					</div>
				) : null}
			</div>
		</li>
	);
}
