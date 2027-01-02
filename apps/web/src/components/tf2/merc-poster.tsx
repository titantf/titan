"use client";

// The merc as a poster: the class name in the display face, the loadout's
// name under it, and the 3D merc on a backdrop in the player's accent (the
// team colours of the site). The one coloured surface of the builder. The
// title block sits above the stage, never on it, so a raised weapon or a tall
// hat cannot cross the class name at any width. The slots he wears stand on
// both sides of him (#7054). Under the poster are the controls of the 3D view,
// while there is one.

import type { MercSpec } from "@hype/tf-stage";
import { cn } from "@hype/ui/lib/utils";
import { type CSSProperties, type ReactNode, useState } from "react";
import { ShowIn3dButton } from "@/components/site/show-in-3d";
import { LoadingBox } from "@/components/site/skullet";
import { useStill3d } from "@/hooks/use-lite";
import { toast } from "@/lib/toast";
import { classTitle } from "./classes";
import { LoadoutStage, type StageSides } from "./loadout-stage";
import { MercStageView } from "./merc-stage-late";
import type { MercStageState } from "./merc-stage-view";
import { MercStill } from "./merc-still";
import { MercViewBar, type PosterTaunt } from "./merc-view-bar";
import { useMercView } from "./use-merc-view";

/*
 * The 3D stage (merc-stage-view.tsx and the stage code it drives) is a chunk
 * of its own: it only ever draws in the browser, after the page is up. Until
 * the merc is in, his class picture stands there, as on the signed-in Loadout;
 * a merc who changes has Skullet's shimmer over him. The canvas covers the
 * stage (absolute), so nothing moves when it arrives.
 */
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

/** Where the merc is drawn: with slots on both sides, the free middle and a
 * part of what lies under them. He is as wide as this at most, so his slots
 * never cover him; an effect that is wider fades out under them. */
export function MercMiddle({
	children,
	slots,
}: {
	children: ReactNode;
	slots?: StageSides;
}) {
	return (
		<div
			className={
				slots
					? "absolute inset-x-[9%] inset-y-0 [mask-image:linear-gradient(to_right,transparent,black_8%,black_92%,transparent)]"
					: "absolute inset-0"
			}
		>
			{children}
		</div>
	);
}

/** The slots on both sides, over the merc's backdrop. The box around them is
 * at least as tall as the taller side. */
export function SlotsBeside({ slots }: { slots?: StageSides }) {
	return slots ? (
		<LoadoutStage
			{...slots}
			className="pointer-events-none relative z-2 p-2 sm:p-3"
			side="clamp(4.75rem, 23%, 6.5rem)"
		/>
	) : null;
}

export function MercPoster({
	className,
	name,
	slots,
	spec,
	taunt,
}: {
	className?: string;
	/** The loadout's name; empty while it has none. */
	name: string;
	/** What stands on both sides of him; he has the whole poster without. */
	slots?: StageSides;
	spec: MercSpec;
	/** The loadout's taunt, when he can play it. */
	taunt?: PosterTaunt;
}) {
	const [state, setState] = useState<MercStageState>("loading");
	/** He has stood here in 3D: a wait after that is one for his new items. */
	const [met, setMet] = useState(false);
	const { hold, offer, show } = useStill3d();
	const view = useMercView();
	const onStage = (next: MercStageState) => {
		setState(next);
		if (next === "ready") {
			setMet(true);
		}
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
					"relative isolate flex w-full flex-col overflow-hidden rounded-2xl bg-brand text-brand-foreground",
					slots
						? "min-h-[28rem] sm:min-h-[34rem]"
						: "aspect-[4/5] max-h-[min(76svh,40rem)]",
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
					<MercMiddle slots={slots}>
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
						{/* In the page's HTML, before anybody knows if this device draws
						    in 3D: on a phone the scripts took seconds to ask for it. */}
						{offer || (state === "loading" && !met) ? (
							<MercStill
								className="absolute inset-0"
								cls={spec.cls}
								effect={spec.unusual}
								fetchPriority="high"
								label={offer ? title : ""}
								team={spec.team}
							/>
						) : null}
						{offer ? <ShowIn3dButton onClick={show} /> : null}
						{state === "failed" && !offer ? (
							<NotDrawn beside={slots !== undefined} spec={spec} />
						) : null}
					</MercMiddle>
					{state === "loading" && !offer ? (
						<>
							{met ? (
								<LoadingBox
									className="pointer-events-none absolute inset-0"
									height="100%"
									radius={0}
									style={SHIMMER}
									width="100%"
								/>
							) : null}
							<span className="sr-only" role="status">
								Getting dressed
							</span>
						</>
					) : null}
					<SlotsBeside slots={slots} />
				</div>
			</div>
			{offer || state === "failed" ? null : (
				<MercViewBar taunt={taunt} view={view} />
			)}
		</>
	);
}

/** His class picture, and why he is not in 3D. */
function NotDrawn({ beside, spec }: { beside: boolean; spec: MercSpec }) {
	return (
		<>
			<div
				className={cn(
					"absolute inset-x-0 top-0",
					beside ? "bottom-36" : "bottom-20"
				)}
			>
				<MercStill
					cls={spec.cls}
					effect={spec.unusual}
					label={classTitle(spec.cls)}
					team={spec.team}
				/>
			</div>
			<p
				className={cn(
					"absolute bottom-4 font-medium",
					beside ? "inset-x-[22%] text-xs" : "inset-x-4 max-w-xs text-sm"
				)}
			>
				The 3D merc could not be drawn here. Your picks still work, and the link
				still opens this loadout.
			</p>
		</>
	);
}
