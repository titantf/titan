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
import type { MapFacts } from "./map-library-facts";
import { MapFlagPills } from "./map-pools/pool-map-flags";
import { poolHref } from "./map-pools/pool-queries";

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

/** Its game mode and size, its missions, what it lacks, and the pools and servers that play it. */
function Facts({ facts }: { facts: MapFacts }) {
	const { flags, kind, missions, pools, servers } = facts;
	return (
		<div className="space-y-1.5 px-3 pb-3 text-muted-foreground text-xs">
			{flags.length > 0 ? (
				<div className="flex flex-wrap gap-1">
					<MapFlagPills flags={flags} />
				</div>
			) : null}
			{kind ? <p className="tabular-nums">{kind}</p> : null}
			{missions ? <p className="tabular-nums">{missions}</p> : null}
			{pools.length > 0 ? (
				<p className="break-words tabular-nums">
					{pools.map(({ id, name }, index) => (
						<span key={id}>
							{index > 0 ? ", " : "In "}
							<Link
								className="text-foreground underline-offset-4 hover:underline"
								href={poolHref(id)}
							>
								{name}
							</Link>
						</span>
					))}
					{servers ? `, on ${servers}` : ", on no server"}
				</p>
			) : (
				<p>In no map pool</p>
			)}
		</div>
	);
}

/**
 * One map of the library as staff see it: picture, name, added date, where it
 * is played, edit and delete.
 */
export function MapLibraryCard({
	item,
	facts,
	canEdit,
	onEdit,
	onDelete,
}: {
	item: NewMapItem;
	/** Null until they are loaded. */
	facts: MapFacts | null;
	canEdit: boolean;
	onEdit: () => void;
	onDelete: () => void;
}) {
	return (
		<li className="flex flex-col overflow-hidden rounded-xl bg-card">
			<MapThumb map={item.map} url={item.thumbnailUrl} />
			{/* The name has the whole width: beside the buttons it broke mid-word. */}
			<div className="p-3">
				<Link
					className="wrap-anywhere block font-semibold text-sm tabular-nums underline-offset-4 hover:underline"
					href={`/maps/${encodeURIComponent(item.map)}` as Route}
				>
					{item.map}
				</Link>
				<div className="flex pointer-coarse:flex-col pointer-coarse:items-start items-center justify-between gap-x-2 max-sm:flex-col max-sm:items-start">
					<div className="flex items-baseline gap-1 text-muted-foreground text-xs">
						<span>Added</span>
						<StaffTime
							date={item.addedAt}
							dateOnly
							empty="on an unknown date"
							relative={false}
						/>
					</div>
					{canEdit ? (
						<div className="-mr-1.5 pointer-coarse:-mb-2 pointer-coarse:-ml-3 flex shrink-0 gap-1 max-sm:-mb-2 max-sm:-ml-3">
							<Button
								aria-label={`Edit ${item.map}`}
								className="pointer-coarse:size-11 max-sm:size-11"
								onClick={onEdit}
								size="icon-sm"
								variant="ghost"
							>
								<PencilIcon />
							</Button>
							<Button
								aria-label={`Delete ${item.map}`}
								className="pointer-coarse:size-11 max-sm:size-11"
								onClick={onDelete}
								size="icon-sm"
								variant="ghost"
							>
								<Trash2Icon />
							</Button>
						</div>
					) : null}
				</div>
			</div>
			{facts ? <Facts facts={facts} /> : null}
		</li>
	);
}
