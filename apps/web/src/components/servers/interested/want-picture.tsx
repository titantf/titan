"use client";

import type { InterestedState } from "@hype/contracts/interested";
import { cn } from "@hype/ui/lib/utils";

import { MapPicture } from "@/components/servers/map-picture";

import { WANT_KINDS } from "./want-kinds";

const ICON = "size-1/3 max-h-10 max-w-10";

/**
 * The picture of something to play: its map. What counts on any map, such as
 * most contracts, gets its kind's icon instead of a map it is not about.
 */
export function WantPicture({
	className,
	height,
	kind,
	map,
	width,
}: Pick<InterestedState, "kind" | "map"> & {
	className?: string;
	/** Its shape in CSS pixels; `className` sizes it. */
	height: number;
	width: number;
}) {
	if (map || kind === "server") {
		return (
			<MapPicture
				className={className}
				height={height}
				map={map}
				px={width}
				width={width}
			/>
		);
	}
	const { Icon } = WANT_KINDS[kind];
	return (
		<span
			aria-hidden="true"
			className={cn(
				"flex items-center justify-center bg-tint-strong text-muted-foreground",
				className
			)}
		>
			<Icon className={ICON} />
		</span>
	);
}
