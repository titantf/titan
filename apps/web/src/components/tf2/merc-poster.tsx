"use client";

// The merc as a poster: the class name in the display face, the loadout's
// name under it, and the 3D merc on a backdrop in the player's accent (the
// team colours of the site). The one coloured surface of the builder. The
// title block sits above the stage, never on it, so a raised weapon or a tall
// hat cannot cross the class name at any width.

import type { MercSpec } from "@hype/tf-stage";
import { cn } from "@hype/ui/lib/utils";
import dynamic from "next/dynamic";
import { type CSSProperties, useState } from "react";
import { SkeletonBox } from "skullet/react";

import { ClassIcon } from "@/components/servers/player-faces";
import { classTitle } from "./classes";
import type { MercStageState } from "./merc-stage-view";

/*
 * The 3D stage (merc-stage-view.tsx and the stage code it drives) is a chunk
 * of its own: it only ever draws in the browser, after the page is up. Until
 * it is in, the stage shows what it shows while the merc loads: the backdrop
 * under Skullet's shimmer. The canvas covers the stage (absolute), so
 * nothing moves when it arrives.
 */
const MercStageView = dynamic(
	() => import("./merc-stage-view").then((m) => m.MercStageView),
	{ loading: () => null, ssr: false }
);

/** Skullet's shimmer in the backdrop's own light, so the poster keeps its
 * colour while the merc loads. */
const SHIMMER = {
	"--skullet-base":
		"color-mix(in oklch, var(--brand-foreground) 14%, transparent)",
	"--skullet-highlight":
		"color-mix(in oklch, var(--brand-foreground) 26%, transparent)",
} as CSSProperties;

/** A spot of light behind the merc, and a darker floor under his feet. The
 * loadout cards stand their stills on the same one. */
export const BACKDROP = {
	backgroundImage: [
		"linear-gradient(to top, color-mix(in oklch, var(--brand) 58%, black) 0%, transparent 24%)",
		"radial-gradient(105% 78% at 50% 40%, color-mix(in oklch, var(--brand) 74%, white) 0%, var(--brand) 52%, color-mix(in oklch, var(--brand) 70%, black) 100%)",
	].join(", "),
};

export function MercPoster({
	className,
	name,
	spec,
}: {
	className?: string;
	/** The loadout's name; empty while it has none. */
	name: string;
	spec: MercSpec;
}) {
	const [state, setState] = useState<MercStageState>("loading");
	const title = classTitle(spec.cls);
	return (
		<div
			className={cn(
				"relative isolate flex aspect-[4/5] max-h-[min(76svh,40rem)] w-full flex-col overflow-hidden rounded-2xl bg-brand text-brand-foreground",
				className
			)}
			style={BACKDROP}
		>
			<div className="shrink-0 px-4 pt-4 sm:px-5 sm:pt-5" data-poster-title="">
				<p className="font-display font-extrabold text-[clamp(2.25rem,9vw,3.5rem)] uppercase leading-[0.9]">
					{title}
				</p>
				{name ? (
					<p className="mt-2 inline-block max-w-full truncate rounded-lg bg-brand-foreground px-2.5 py-1 font-semibold text-[15px] text-brand leading-tight">
						{name}
					</p>
				) : null}
			</div>
			<div className="relative min-h-0 flex-1" data-poster-stage="">
				<MercStageView
					className="absolute inset-0 size-full cursor-grab touch-pan-y active:cursor-grabbing"
					label={name ? `${title} in ${name}` : `${title} in this loadout`}
					onState={setState}
					spec={spec}
				/>
				{state === "loading" ? (
					<>
						<SkeletonBox
							className="pointer-events-none absolute inset-0"
							height="100%"
							radius={0}
							style={SHIMMER}
							width="100%"
						/>
						<span className="sr-only" role="status">
							Getting dressed
						</span>
					</>
				) : null}
				{state === "failed" ? (
					<>
						<ClassIcon
							className="pointer-events-none absolute inset-x-0 top-[6%] h-[64%] w-full"
							tfClass={spec.cls}
						/>
						<p className="absolute inset-x-4 bottom-4 max-w-xs font-medium text-sm">
							The 3D merc could not be drawn here. Your picks still work, and
							the link still opens this loadout.
						</p>
					</>
				) : null}
			</div>
		</div>
	);
}
