"use client";

// A saved loadout as its face: the merc himself, dressed, as a still on the
// poster's backdrop, his weapons left and his cosmetics right of him as in the
// game (#7054), his taunts in a row under him, and the loadout's name.
// Pressing the merc or the name opens the loadout in the builder; a tile shows
// what its item is. The still is drawn once the card comes into view; where 3D
// cannot be drawn, and in low performance mode, his class picture stands
// there. While the still or the icons come, Skullet draws their skeleton; a
// skeleton's sample card asks for neither.

import type { ClassCatalog, MercSpec } from "@hype/tf-stage";
import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import Link from "next/link";
import { type RefObject, useEffect, useRef, useState } from "react";

import {
	LoadingPart,
	SKULLET_BLOCK,
	useIsSample,
} from "@/components/site/skullet";

import { useLite } from "@/hooks/use-lite";
import { classTitle } from "../classes";
import { LoadoutStage } from "../loadout-stage";
import { BACKDROP } from "../merc-poster";
import { MercStill } from "../merc-still";
import { useKitCatalog } from "../use-kit-catalog";
import { type LoadoutPayload, openHref, payloadMerc } from "./loadout-payload";
import { LoadoutTiles, shownSlots } from "./loadout-tiles";
import { PORTRAIT_HEIGHT, PORTRAIT_WIDTH, portraitOf } from "./portraits";

/** Each side of the merc. Four tiles fit under the class name on the
 * narrowest phone, and a wide card's tiles stay smaller than the merc. */
const SIDE = "min(26%, 4rem)";
/** Under the class name. */
const SIDE_TOP = "pt-9.5";
/** Cards a little below the fold are shot before they scroll in. */
const SEEN_MARGIN = "240px";

/** True once the element has come near the view; it stays true after. */
function useSeen(ref: RefObject<Element | null>): boolean {
	const [seen, setSeen] = useState(false);
	useEffect(() => {
		const node = ref.current;
		if (!node || seen) {
			return;
		}
		const watcher = new IntersectionObserver(
			(entries) => {
				if (entries.some((entry) => entry.isIntersecting)) {
					setSeen(true);
				}
			},
			{ rootMargin: SEEN_MARGIN }
		);
		watcher.observe(node);
		return () => watcher.disconnect();
	}, [ref, seen]);
	return seen;
}

type Still =
	{ state: "wait" } | { state: "none" } | { state: "shown"; url: string };

const WAIT: Still = { state: "wait" };
const NONE: Still = { state: "none" };

/** The still of a loadout's merc, asked for once `seen`; none of a sample. */
function useStill(
	payload: LoadoutPayload,
	seen: boolean,
	sample: boolean
): { catalog: ClassCatalog | null; still: Still } {
	const { catalog, state } = useKitCatalog(
		payload.class,
		!sample,
		payload.items.some((item) => item.slot === "taunt")
	);
	const lite = useLite();
	const [shot, setShot] = useState<{ key: string; url: string | null } | null>(
		null
	);
	// The still is taken again when the merc changes, not on every new object.
	const key = catalog ? JSON.stringify(payloadMerc(payload, catalog)) : "";

	useEffect(() => {
		if (!(seen && key) || sample || lite !== false) {
			return;
		}
		let live = true;
		portraitOf(JSON.parse(key) as MercSpec).then((url) => {
			if (live) {
				setShot({ key, url });
			}
		});
		return () => {
			live = false;
		};
	}, [key, lite, sample, seen]);

	if (state === "failed" || lite) {
		return { catalog, still: NONE };
	}
	if (!shot || shot.key !== key) {
		return { catalog, still: WAIT };
	}
	return {
		catalog,
		still: shot.url ? { state: "shown", url: shot.url } : NONE,
	};
}

/** The merc on his backdrop, under his class name. */
function FacePoster({
	catalog,
	payload,
	still,
}: {
	catalog: ClassCatalog | null;
	payload: LoadoutPayload;
	still: Still;
}) {
	return (
		<LoadingPart
			className="rounded-xl"
			label="Drawing the merc"
			loading={still.state === "wait"}
		>
			<span
				className="relative isolate block aspect-[3/4] overflow-hidden rounded-xl bg-brand text-brand-foreground"
				{...SKULLET_BLOCK}
				style={BACKDROP}
			>
				{still.state === "shown" ? (
					// biome-ignore lint/performance/noImgElement: a still drawn in this browser, as a blob address
					<img
						alt=""
						className="absolute inset-0 size-full object-cover transition-transform duration-200 group-hover/face:scale-[1.04]"
						decoding="async"
						height={PORTRAIT_HEIGHT}
						src={still.url}
						width={PORTRAIT_WIDTH}
					/>
				) : null}
				{still.state === "none" ? (
					<span className="absolute inset-x-0 top-[14%] bottom-0">
						<MercStill
							cls={payload.class}
							effect={
								catalog ? payloadMerc(payload, catalog).unusual : undefined
							}
						/>
					</span>
				) : null}
				<span className="absolute top-2.5 left-3 font-display font-extrabold text-xl uppercase leading-none">
					{classTitle(payload.class)}
				</span>
			</span>
		</LoadingPart>
	);
}

export function LoadoutFace({
	className,
	name,
	payload,
	showName = true,
	slug,
}: {
	className?: string;
	name: string;
	payload: LoadoutPayload;
	/** Off where the card writes the name itself (it can be renamed there). */
	showName?: boolean;
	slug: string;
}) {
	const ref = useRef<HTMLDivElement>(null);
	const seen = useSeen(ref);
	const sample = useIsSample();
	const { catalog, still } = useStill(payload, seen, sample);
	const { cosmetics, taunts, weapons } = shownSlots(payload);
	return (
		<div className={cn("group/face relative min-w-0", className)} ref={ref}>
			{/* Over the merc and the name, under the tiles. */}
			<Link
				aria-label={`Open ${name}, ${classTitle(payload.class)}`}
				className="absolute inset-0 z-1 rounded-xl outline-none focus-visible:ring-3 focus-visible:ring-ring"
				href={openHref(slug) as Route}
				prefetch={false}
			/>
			<LoadoutStage
				cosmetics={
					<LoadoutTiles
						catalog={catalog}
						label="Loading the cosmetics"
						slots={cosmetics}
					/>
				}
				cosmeticsClassName={cn(SIDE_TOP, "pr-1.5")}
				side={SIDE}
				weapons={
					<LoadoutTiles
						catalog={catalog}
						label="Loading the weapons"
						slots={weapons}
					/>
				}
				weaponsClassName={cn(SIDE_TOP, "pl-1.5")}
			>
				<FacePoster catalog={catalog} payload={payload} still={still} />
			</LoadoutStage>
			{taunts.length > 0 ? (
				<div className="pointer-events-none relative z-2 mt-2">
					<LoadoutTiles
						catalog={catalog}
						className="grid-cols-[repeat(auto-fill,minmax(2rem,1fr))]"
						label="Loading the taunts"
						slots={taunts}
					/>
				</div>
			) : null}
			{showName ? (
				<span className="mt-2 block truncate font-semibold text-[15px] leading-tight">
					{name}
				</span>
			) : null}
		</div>
	);
}
