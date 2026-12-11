"use client";

// A saved loadout as its face: the merc himself, dressed, as a still on the
// poster's backdrop, the items he wears under him, and the loadout's name.
// Pressing it opens the loadout in the builder. The still is drawn once the
// card comes into view; where 3D cannot be drawn the items stand on the
// backdrop instead. While the still or the icons come, Skullet draws their
// skeleton; a skeleton's sample card asks for neither.

import type { ClassCatalog, MercSpec } from "@hype/tf-stage";
import { catalogItem } from "@hype/tf-stage";
import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import Link from "next/link";
import type { RefObject } from "react";
import { useEffect, useRef, useState } from "react";

import {
	LoadingPart,
	SKULLET_BLOCK,
	useIsSample,
} from "@/components/site/skullet";

import { classTitle } from "../classes";
import { Tf2ItemTile } from "../item-tile";
import { BACKDROP } from "../merc-poster";
import { useCatalog } from "../use-catalog";
import type { LoadoutPayload } from "./loadout-payload";
import { openHref, payloadMerc } from "./loadout-payload";
import { PORTRAIT_HEIGHT, PORTRAIT_WIDTH, portraitOf } from "./portraits";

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
			([entry]) => {
				if (entry?.isIntersecting) {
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
	| { state: "wait" }
	| { state: "none" }
	| { state: "shown"; url: string };

const WAIT: Still = { state: "wait" };
const NONE: Still = { state: "none" };

/** The still of a loadout's merc, asked for once `seen`; none of a sample. */
function useStill(
	payload: LoadoutPayload,
	seen: boolean,
	sample: boolean
): { catalog: ClassCatalog | null; still: Still } {
	const { catalog, state } = useCatalog(payload.class, !sample);
	const [shot, setShot] = useState<{ key: string; url: string | null } | null>(
		null
	);
	// The still is taken again when the merc changes, not on every new object.
	const key = catalog ? JSON.stringify(payloadMerc(payload, catalog)) : "";

	useEffect(() => {
		if (!(seen && key) || sample) {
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
	}, [key, sample, seen]);

	if (state === "failed") {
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

/** The worn items as small tiles, six to a row; a skeleton of the row
 * until the icons are read. */
function LoadoutItems({
	catalog,
	className,
	gridClassName,
	payload,
	tileClassName,
}: {
	/** Null while the catalog loads: the row keeps its height. */
	catalog: ClassCatalog | null;
	/** The row's place on the card. */
	className?: string;
	/** The grid's own columns and gaps. */
	gridClassName?: string;
	payload: LoadoutPayload;
	tileClassName?: string;
}) {
	return (
		<div className={className}>
			<LoadingPart label="Loading the items" loading={catalog === null}>
				<span className={cn("grid grid-cols-6 gap-1", gridClassName)}>
					{payload.items.map((item) => {
						const icon = catalog ? catalogItem(catalog, item.defindex)?.i : "";
						if (icon === undefined) {
							return null;
						}
						return icon ? (
							<Tf2ItemTile
								className={cn("p-0.5", tileClassName)}
								icon={icon}
								key={item.defindex}
							/>
						) : (
							// Measured while the icons are read: a block per tile.
							<span
								className="aspect-square rounded-md"
								key={item.defindex}
								{...SKULLET_BLOCK}
							/>
						);
					})}
				</span>
			</LoadingPart>
		</div>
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
	const ref = useRef<HTMLAnchorElement>(null);
	const seen = useSeen(ref);
	const sample = useIsSample();
	const { catalog, still } = useStill(payload, seen, sample);
	const cls = classTitle(payload.class);
	return (
		<Link
			aria-label={`Open ${name}, ${cls}`}
			className={cn(
				"group/face focus-visible:ring-ring block min-w-0 rounded-xl outline-none focus-visible:ring-3",
				className
			)}
			href={openHref(slug) as Route}
			prefetch={false}
			ref={ref}
		>
			<LoadingPart
				className="rounded-xl"
				label="Drawing the merc"
				loading={still.state === "wait"}
			>
				<span
					className="bg-brand text-brand-foreground relative isolate block aspect-[3/4] overflow-hidden rounded-xl"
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
					<span className="font-display absolute top-2.5 left-3 text-xl leading-none font-extrabold uppercase">
						{cls}
					</span>
					{still.state === "none" ? (
						<LoadoutItems
							catalog={catalog}
							className="absolute inset-x-3 bottom-3"
							gridClassName="grid-cols-3 gap-1.5"
							payload={payload}
							tileClassName="bg-background/90 p-1.5"
						/>
					) : null}
				</span>
			</LoadingPart>
			{still.state === "none" ? null : (
				<LoadoutItems catalog={catalog} className="mt-2" payload={payload} />
			)}
			{showName ? (
				<span className="mt-2 block truncate text-[15px] leading-tight font-semibold">
					{name}
				</span>
			) : null}
		</Link>
	);
}
