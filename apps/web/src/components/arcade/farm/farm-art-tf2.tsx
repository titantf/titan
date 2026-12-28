/**
 * Titan Farm art taken from Team Fortress 2 itself: the backpack icons of
 * real TF2 items for the farm's tools, the farmhouse of Harvest
 * (koth_harvest_final) behind the field and the clouds of TF2's skybox
 * drifting over it. Pulled from the game files (the map, tf2_misc_dir.vpk
 * and tf2_textures_dir.vpk), hosted here in public/arcade/farm/tf2 as WebP.
 * Sources are listed in apps/web/ART-CREDITS.md.
 */
import { cn } from "@hype/ui/lib/utils";

import { Settled } from "@/components/site/settled";

const BASE = "/arcade/farm/tf2";

/** Each farm tool and the TF2 item whose backpack icon stands in for it. */
export const TF2_ITEMS = {
	/** Daily check-in: the Secret Saxton gift. */
	daily: { file: "secret-saxton", name: "Secret Saxton" },
	/** Friends: the Postal Pummeler, a mailbox on a post. */
	friends: { file: "postal-pummeler", name: "Postal Pummeler" },
	/** Harvest: the Kukri. */
	harvest: { file: "kukri", name: "Kukri" },
	/** Plant: the Market Gardener shovel. */
	plant: { file: "market-gardener", name: "Market Gardener" },
	/** Your seeds: the Fall 2013 Gourd Crate, gourds and straw. */
	seeds: { file: "gourd-crate", name: "Fall 2013 Gourd Crate" },
	/** The seed shop: the Mann Co. Store Package. */
	shop: { file: "store-package", name: "Mann Co. Store Package" },
} as const;

export type Tf2Item = keyof typeof TF2_ITEMS;

/** A TF2 backpack icon (256 px square WebP, transparent). */
export function Tf2ItemArt({
	item,
	className,
}: {
	item: Tf2Item;
	className?: string;
}) {
	return (
		// biome-ignore lint/performance/noImgElement: a 5 to 13 KB static icon; next/image adds nothing here.
		<img
			alt=""
			aria-hidden="true"
			className={cn("tf-item-art object-contain", className)}
			decoding="async"
			draggable={false}
			height={256}
			src={`${BASE}/${TF2_ITEMS[item].file}.webp`}
			width={256}
		/>
	);
}

/**
 * The backdrop: the farmhouse yard of Harvest, TF2's farm map, rendered from
 * the map file itself with the map's own sun and sky. Day is its golden
 * afternoon; night is the Harvest Event's moonlit sky. Both are softened as a
 * plate, with three of TF2's skybox cloud cards (skybox/cloud001a to c)
 * drifting across the sky. CSS shows the plate that fits the theme; the
 * ground at the foot of the scene is a plain fill the plot stands on.
 *
 * Only the night plate, the one for the site's default theme, loads at once,
 * and first: it is the largest thing a phone shows of the Arcade page, and
 * without the priority its 20 KB came in after most scripts (3.3 s).
 * The rest waits for the layout (`loading="lazy"`): asked for at once, these
 * pictures shared a slow phone's line with the site's styles, and the page
 * stayed blank until those were in (#1459). A picture that CSS hides then
 * never loads.
 */
const CLOUDS = [
	{ file: "a", h: 240 },
	{ file: "b", h: 255 },
	{ file: "c", h: 240 },
] as const;

export function FarmLand() {
	return (
		<div aria-hidden="true" className="tf-land">
			{(["day", "night"] as const).map((time) => (
				<Settled key={time}>
					{/* biome-ignore lint/performance/noImgElement: a fixed backdrop with its own srcset; next/image adds nothing here. */}
					<img
						alt=""
						className="tf-land-plate"
						data-time={time}
						decoding="async"
						draggable={false}
						fetchPriority={time === "night" ? "high" : undefined}
						height={1080}
						loading={time === "day" ? "lazy" : undefined}
						sizes="(max-width: 767px) 100vw, 90vw"
						src={`${BASE}/harvest-${time}-1920.webp`}
						srcSet={`${BASE}/harvest-${time}-1280.webp 1280w, ${BASE}/harvest-${time}-1920.webp 1920w`}
						width={1920}
					/>
				</Settled>
			))}
			<div className="tf-clouds">
				{CLOUDS.map((cloud) => (
					// biome-ignore lint/performance/noImgElement: 27 to 32 KB static cloud cards; next/image adds nothing here.
					<img
						alt=""
						className="tf-cloud"
						data-cloud={cloud.file}
						decoding="async"
						draggable={false}
						height={cloud.h}
						key={cloud.file}
						loading="lazy"
						src={`${BASE}/clouds/${cloud.file}.webp`}
						width={480}
					/>
				))}
			</div>
			<div className="tf-land-ground" />
		</div>
	);
}

/**
 * Farmyard props beside the bed, rendered from TF2's own prop models (the
 * titan-tf2-render pipeline: the 3/4 view of the backpack icons, lit by the
 * one rig every farm render shares).
 * All are drawn at one world scale, so their widths (percent of the bed's
 * width) keep their true sizes against each other. `edge` is the distance
 * from the side that faces the bed, `lift` sets a prop back from the front.
 * Painted in list order, back to front. Only wide screens show them
 * (farm-land.css), and only those load them.
 */
const PROPS = {
	left: [
		{ edge: 3, file: "barrel", h: 349, lift: 7, w: 231, width: 22.5 },
		{ edge: 17, file: "haybale", h: 275, lift: 0, w: 370, width: 36 },
		{ edge: 47, file: "fork", h: 276, lift: 1, w: 97, width: 9.4 },
		{ edge: -2, file: "bucket", h: 157, lift: -3, w: 125, width: 12.2 },
	],
	right: [
		{ edge: 36, file: "shovel", h: 277, lift: 6, w: 87, width: 8.5 },
		{ edge: 12, file: "wheelbarrow", h: 322, lift: 4, w: 300, width: 29.2 },
		{ edge: 0, file: "grain-sack", h: 250, lift: -2, w: 140, width: 13.6 },
	],
} as const;

export function FarmProps() {
	return (
		<>
			{(["left", "right"] as const).map((side) => (
				<div
					aria-hidden="true"
					className="tf-props"
					data-side={side}
					key={side}
				>
					{PROPS[side].map((prop) => (
						// biome-ignore lint/performance/noImgElement: 5 to 19 KB static renders; next/image adds nothing here.
						<img
							alt=""
							className="tf-prop"
							decoding="async"
							draggable={false}
							height={prop.h}
							key={prop.file}
							loading="lazy"
							src={`${BASE}/props/${prop.file}.webp`}
							style={{
								bottom: `${prop.lift}%`,
								[side === "left" ? "right" : "left"]: `${prop.edge}%`,
								width: `${prop.width}%`,
							}}
							width={prop.w}
						/>
					))}
				</div>
			))}
		</>
	);
}
