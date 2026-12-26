"use client";

// The merc as a poster: the class name in the display face, the loadout's
// name under it, and the 3D merc on a backdrop in the player's accent (the
// team colours of the site). The one coloured surface of the builder. The
// title block sits above the stage, never on it, so a raised weapon or a tall
// hat cannot cross the class name at any width. Under the poster are the
// controls of the 3D view, while there is one.

import type { MercSpec } from "@hype/tf-stage";
import { cn } from "@hype/ui/lib/utils";
import dynamic from "next/dynamic";
import { type CSSProperties, useState } from "react";
import { ShowIn3dButton } from "@/components/site/show-in-3d";
import { LoadingBox } from "@/components/site/skullet";
import { useStill3d } from "@/hooks/use-lite";
import { toast } from "@/lib/toast";
import { classTitle } from "./classes";
import type { MercStageState } from "./merc-stage-view";
import { MercStill } from "./merc-still";
import { MercViewBar, type PosterTaunt } from "./merc-view-bar";
import { useMercView } from "./use-merc-view";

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

/** The poster's light in the player's accent (the titan 3D avatar too). */
export const POSTER_TONES = {
	edge: "color-mix(in oklch, var(--brand) 70%, black)",
	mid: "var(--brand)",
	spot: "color-mix(in oklch, var(--brand) 74%, white)",
};

/** A spot of light behind the merc, and a darker floor under his feet. The
 * loadout cards stand their stills on the same one. */
export const BACKDROP = {
	backgroundImage: [
		"linear-gradient(to top, color-mix(in oklch, var(--brand) 58%, black) 0%, transparent 24%)",
		`radial-gradient(105% 78% at 50% 40%, ${POSTER_TONES.spot} 0%, ${POSTER_TONES.mid} 52%, ${POSTER_TONES.edge} 100%)`,
	].join(", "),
};

export function MercPoster({
	className,
	name,
	spec,
	taunt,
}: {
	className?: string;
	/** The loadout's name; empty while it has none. */
	name: string;
	spec: MercSpec;
	/** The loadout's taunt, when he can play it. */
	taunt?: PosterTaunt;
}) {
	const [state, setState] = useState<MercStageState>("loading");
	const { hold, offer, show } = useStill3d();
	const view = useMercView();
	const onStage = (next: MercStageState) => {
		setState(next);
		// Without his taunt he goes back to standing in his pose.
		if (next === "failed" && taunt?.playing) {
			taunt.onPlaying(false);
			toast.error("The taunt did not load. Press Play to try again.");
		}
	};
	const title = classTitle(spec.cls);
	const label = name ? `${title} in ${name}` : `${title} in this loadout`;
	return (
		<>
			<div
				className={cn(
					"relative isolate flex aspect-[4/5] max-h-[min(76svh,40rem)] w-full flex-col overflow-hidden rounded-2xl bg-brand text-brand-foreground",
					className
				)}
				style={BACKDROP}
			>
				<div
					className="shrink-0 px-4 pt-4 sm:px-5 sm:pt-5"
					data-poster-title=""
				>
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
					{hold ? null : (
						<MercStageView
							className={cn(
								"absolute inset-0 size-full cursor-grab touch-pan-y active:cursor-grabbing",
								// A hat's flames are taller than a close-up: they fade out
								// under the title and are not cut in a straight line.
								view.closeUp &&
									"[mask-image:linear-gradient(to_bottom,transparent,black_14%)]"
							)}
							closeUp={view.closeUp}
							label={label}
							light={view.light}
							onState={onStage}
							spec={spec}
						/>
					)}
					{offer ? (
						<>
							<MercStill
								className="absolute inset-0"
								cls={spec.cls}
								effect={spec.unusual}
								label={title}
								team={spec.team}
							/>
							<ShowIn3dButton onClick={show} />
						</>
					) : null}
					{state === "loading" && !offer ? (
						<>
							<LoadingBox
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
					{state === "failed" && !offer ? (
						<>
							<div className="absolute inset-x-0 top-0 bottom-20">
								<MercStill
									cls={spec.cls}
									effect={spec.unusual}
									label={title}
									team={spec.team}
								/>
							</div>
							<p className="absolute inset-x-4 bottom-4 max-w-xs font-medium text-sm">
								The 3D merc could not be drawn here. Your picks still work, and
								the link still opens this loadout.
							</p>
						</>
					) : null}
				</div>
			</div>
			{offer || state === "failed" ? null : (
				<MercViewBar taunt={taunt} view={view} />
			)}
		</>
	);
}
