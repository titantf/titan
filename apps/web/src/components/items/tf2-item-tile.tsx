"use client";

// The one tile of a TF2 item (#1621): its backpack picture in the site's item
// frame, over the fade into TF2's own item colour (the yellow of a Unique).
// The TF2 builder, the weapon loadout, the Outpost and the mission editor all
// draw it. An Unusual has the purple border of every Unusual on the site
// (#1971), a painted item its paint as a dot, and one with a killstreak or a
// spell a small mark for each. Given a name and an icon of the TF2 catalog (its
// path there, or the full address the server made of it), the
// picture opens the item preview card.

import { TF2_UNIQUE } from "@hype/contracts/tf2-trading/quality-color";
import { DEFAULT_ASSET_BASE, iconUrl, type TeamId } from "@hype/tf-stage";
import { cn } from "@hype/ui/lib/utils";
import { GhostIcon, ZapIcon } from "lucide-react";
import { type CSSProperties, type ReactNode, useState } from "react";

import { useIsSample } from "@/components/site/skullet";
import { paintCan, paintCss, teamPaint } from "@/components/tf2/paints";
import type { WornFigure } from "@/components/tf2/worn-figure";

import { noPicture } from "./no-picture";
import { ItemHover } from "./preview/item-hover";
import type { Tf2Look } from "./preview/tf2-lines";

/**
 * The picture; the default one while it is looked up, when the item has none
 * and when it does not load. An element, not a component: the preview card puts
 * its handlers on it.
 */
function tf2Picture(src: string, priority: boolean, onError: () => void) {
	if (!src) {
		return noPicture({ alt: "", size: 96 });
	}
	return (
		// biome-ignore lint/performance/noImgElement: TF2 pictures are static and served as they are, from /assets or Steam's own CDN (no next/image loader)
		// biome-ignore lint/a11y/noNoninteractiveElementInteractions: onError is a load event (default picture), not a user interaction
		<img
			alt=""
			className="size-full object-contain"
			decoding="async"
			fetchPriority={priority ? "high" : undefined}
			height={96}
			loading={priority ? "eager" : "lazy"}
			onError={onError}
			src={src}
			width={96}
		/>
	);
}

/** The picture of `address`, and the default one once that does not load. */
function useTf2Picture(address: string, priority: boolean) {
	const [broken, setBroken] = useState("");
	return tf2Picture(address === broken ? "" : address, priority, () =>
		setBroken(address)
	);
}

/** The small marks of what an item has on it (#1909); its card says which. */
const MARKS = [
	{ has: (look: Tf2Look) => look.killstreak, Icon: ZapIcon, id: "killstreak" },
	{
		has: (look: Tf2Look) => look.spells?.length,
		Icon: GhostIcon,
		id: "spells",
	},
] as const;

function Marks({ look }: { look: Tf2Look }) {
	const worn = MARKS.filter(({ has }) => has(look));
	if (worn.length === 0) {
		return null;
	}
	return (
		<span
			aria-hidden
			className="pointer-events-none absolute bottom-1 left-1 flex gap-0.5"
		>
			{worn.map(({ Icon, id }) => (
				<span
					className="flex size-4.5 items-center justify-center rounded-full bg-background/85 text-foreground"
					data-mark={id}
					key={id}
				>
					<Icon className="size-3" />
				</span>
			))}
		</span>
	);
}

function PaintDot({ paint, small }: { paint: number; small: boolean }) {
	return (
		<span
			aria-hidden
			className={cn(
				"pointer-events-none absolute rounded-full ring-background",
				small
					? "top-0.5 right-0.5 size-2 ring-1"
					: "top-1 right-1 size-3 ring-2"
			)}
			data-paint={paintCss(paint)}
			style={{ backgroundColor: paintCss(paint) }}
		/>
	);
}

export function Tf2ItemTile({
	badge,
	className,
	figure,
	icon,
	look,
	name,
	paint,
	priority = false,
	quantity = 1,
	slot = "Cosmetic",
	small = false,
	src,
	team,
	tone = TF2_UNIQUE,
}: {
	/** What the place adds on the tile itself (the Outpost's "TF2" mark). */
	badge?: ReactNode;
	className?: string;
	/** Its class with it on: the preview card can open it in 3D. */
	figure?: WornFigure;
	/** Backpack icon, as the catalog names it. */
	icon?: string;
	/** What it has on it: border and marks on the tile, lines on the card. */
	look?: Tf2Look;
	/** The item's name: the icon opens its preview card. */
	name?: string;
	/** The paint on it, as 0xRRGGBB (a team paint by its RED colour). */
	paint?: number;
	/** The large picture at the top of a page: it loads before the rest. */
	priority?: boolean;
	/** How many of it; written on the tile when more than one. */
	quantity?: number;
	/** The slot it goes in ("Primary", "Cosmetic 1"), for the card; null where
	 * the place does not know. */
	slot?: string | null;
	/** Too small for marks: only the paint dot, and that small too. */
	small?: boolean;
	/** The picture's own address, where a list hands one over. */
	src?: string | null;
	/** The team it is shown on: a team paint takes that team's colour. */
	team?: TeamId;
	/** The item's quality colour; the yellow of a Unique when left out. */
	tone?: string;
}) {
	// A skeleton's sample tile is measured, never drawn: it loads no picture.
	const sample = useIsSample();
	const worn =
		paint === undefined || team === undefined ? paint : teamPaint(paint, team);
	const address = src ?? (icon ? iconUrl(DEFAULT_ASSET_BASE, icon) : "");
	const drawn = useTf2Picture(address, priority);
	const picture = sample ? null : drawn;
	const opens = Boolean(picture && icon && name);
	return (
		<span
			className={cn(
				"item-frame relative flex aspect-square w-full items-center justify-center overflow-hidden p-1.5",
				className
			)}
			data-unusual={look?.effect ? "" : undefined}
			style={{ "--q": tone } as CSSProperties}
			title={opens ? undefined : name}
		>
			{picture && icon && name ? (
				<ItemHover
					item={{
						itemId: null,
						name,
						tf2: {
							color: tone === TF2_UNIQUE ? undefined : tone,
							figure,
							icon,
							look,
							paint:
								worn === undefined
									? null
									: { color: worn, name: paintCan(worn)?.name ?? null },
							slot,
						},
					}}
					render={picture}
				/>
			) : (
				picture
			)}
			{worn === undefined ? null : <PaintDot paint={worn} small={small} />}
			{look && !small ? <Marks look={look} /> : null}
			{quantity > 1 ? (
				<span
					aria-hidden
					className="pointer-events-none absolute top-0.5 left-0.5 rounded-sm bg-background/85 px-1 font-bold text-foreground text-xs tabular-nums leading-4"
				>
					{quantity}x
				</span>
			) : null}
			{badge}
		</span>
	);
}

/** The frame of an item that has no picture yet: its name instead. */
export function Tf2NameTile({ name }: { name: string }) {
	return (
		<span className="flex aspect-square w-full items-center justify-center overflow-hidden rounded-[min(16%,15px)] bg-muted p-1.5 text-center font-medium text-[11px] text-foreground leading-tight">
			<span className="line-clamp-4 min-w-0 break-words">{name}</span>
		</span>
	);
}

/** The frame of a slot nothing is in. */
export function Tf2EmptyTile({ children }: { children?: ReactNode }) {
	return (
		<span className="flex aspect-square w-full items-center justify-center rounded-[min(16%,15px)] bg-muted text-muted-foreground">
			{children}
		</span>
	);
}
