"use client";

// A saved loadout as its face: the merc himself, dressed, as a still on the
// poster's backdrop, the items he wears under him, and the loadout's name.
// Pressing it opens the loadout in the builder. The still is drawn once the
// card comes into view; where 3D cannot be drawn the items stand on the
// backdrop instead, as they do in low performance mode. While the still or the icons come, Skullet draws their
// skeleton; a skeleton's sample card asks for neither.

import type { ClassCatalog, MercSpec } from "@hype/tf-stage";
import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import Link from "next/link";
import { type RefObject, useEffect, useRef, useState } from "react";

import { Tf2ItemTile } from "@/components/items/tf2-item-tile";
import {
	LoadingPart,
	SKULLET_BLOCK,
	useIsSample,
} from "@/components/site/skullet";

import { useLite } from "@/hooks/use-lite";
import { classTitle } from "../classes";
import { kitEntry } from "../gold-items";
import { cardName, wornTone } from "../item-quality";
import {
	isCosmeticSlot,
	type KitItem,
	SLOTS,
	type SlotId,
} from "../loadout-kit";
import { BACKDROP } from "../merc-poster";
import { RandomTile } from "../random-tile";
import { strangeLook } from "../strange-pick";
import { useKitCatalog } from "../use-kit-catalog";
import { useLookNames } from "../use-look-names";
import { wornFigure } from "../worn-figure";
import { wornLook } from "../worn-look";
import {
	type LoadoutPayload,
	openHref,
	payloadLoadout,
	payloadMerc,
} from "./loadout-payload";
import { PORTRAIT_HEIGHT, PORTRAIT_WIDTH, portraitOf } from "./portraits";

/** Three weapons and three cosmetics. */
const WORN_SLOTS = 6;
/** More items than this stand smaller on the backdrop. */
const BIG_TILES = 9;
/** Cards a little below the fold are shot before they scroll in. */
const SEEN_MARGIN = "240px";

/** "Primary", "Taunt 3"; a cosmetic says what it is by itself. */
const slotName = (slot: SlotId): string | undefined =>
	isCosmeticSlot(slot) ? undefined : SLOTS.find(({ id }) => id === slot)?.name;

/** A tile of the card: an item, or a slot that is random (#2285). */
interface Shown {
	id: SlotId;
	item: KitItem | undefined;
}

/** The slots in use, in order. */
function shownOf(payload: LoadoutPayload): Shown[] {
	const { kit, random = {} } = payloadLoadout(payload, "");
	return SLOTS.filter(({ id }) => kit?.[id] || random[id]).map(({ id }) => ({
		id,
		item: random[id] ? undefined : kit?.[id],
	}));
}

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

/** The items as small tiles, six to a row, or two rows of seven with eight
 * taunts; a skeleton of the rows until the icons are read. */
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
	const shown = shownOf(payload);
	const namesOf = useLookNames(catalog ? shown.map(({ item }) => item) : []);
	return (
		<div className={className}>
			<LoadingPart label="Loading the items" loading={catalog === null}>
				<span
					className={cn(
						"grid gap-1",
						shown.length > WORN_SLOTS ? "grid-cols-7" : "grid-cols-6",
						gridClassName
					)}
				>
					{shown.map(({ id, item }) => {
						if (!item) {
							return <RandomTile key={id} small />;
						}
						const entry = catalog ? kitEntry(catalog, item) : undefined;
						if (catalog && !entry?.i) {
							return null;
						}
						const names = namesOf(id, item);
						return entry?.i ? (
							<Tf2ItemTile
								className={cn("p-0.5", tileClassName)}
								figure={wornFigure(catalog, item)}
								icon={names.picture ?? entry.i}
								key={id}
								look={wornLook(item, names, strangeLook(id, item))}
								name={cardName(item, entry.n, names.skin)}
								paint={item.paint}
								slot={slotName(id)}
								small
								tone={wornTone(item)}
							/>
						) : (
							// Measured while the icons are read: a block per tile.
							<span
								className="aspect-square rounded-md"
								key={id}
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
				"group/face block min-w-0 rounded-xl outline-none focus-visible:ring-3 focus-visible:ring-ring",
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
					<span className="absolute top-2.5 left-3 font-display font-extrabold text-xl uppercase leading-none">
						{cls}
					</span>
					{still.state === "none" ? (
						<LoadoutItems
							catalog={catalog}
							className="absolute inset-x-3 bottom-3"
							gridClassName={
								shownOf(payload).length > BIG_TILES
									? "grid-cols-4 gap-1"
									: "grid-cols-3 gap-1.5"
							}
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
				<span className="mt-2 block truncate font-semibold text-[15px] leading-tight">
					{name}
				</span>
			) : null}
		</Link>
	);
}
