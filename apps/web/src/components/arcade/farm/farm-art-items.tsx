/**
 * Titan Farm art: the things in your hands and pockets. Harvests, the water
 * bucket and the water tower are renders of TF2 models (the harvest
 * pumpkins, the island cabbage plant, the island flower, the cornbread and
 * plain loaf from the Sandvich family, 2Fort's metal bucket, the mining
 * water tower, the Mann Co. sack from Mann vs. Machine), WebP in
 * public/arcade/farm/tf2. A drip is TF2's own rain drop sprite. Sources:
 * apps/web/ART-CREDITS.md.
 */
import { cn } from "@hype/ui/lib/utils";

const BASE = "/arcade/farm/tf2";

/** The crops with art; an id the art does not know shows as squash. */
const FRUITS = new Set([
	"cabbage",
	"corn",
	"peppers",
	"pumpkin",
	"squash",
	"wheat",
]);

const fruitSrc = (id: string) =>
	`${BASE}/fruit/${FRUITS.has(id) ? id : "squash"}.webp`;

function Sprite({
	src,
	className,
	width = 256,
	height = 256,
}: {
	src: string;
	className?: string;
	width?: number;
	height?: number;
}) {
	return (
		// biome-ignore lint/performance/noImgElement: a 1 to 20 KB static icon; next/image adds nothing here.
		<img
			alt=""
			aria-hidden="true"
			className={cn("object-contain", className)}
			decoding="async"
			draggable={false}
			height={height}
			src={src}
			width={width}
		/>
	);
}

/** One harvest of crop `id`. */
export function FruitArt({
	id,
	className,
}: {
	id: string;
	className?: string;
}) {
	return <Sprite className={className} src={fruitSrc(id)} />;
}

/** The water bucket: 2Fort's metal bucket. */
export function BucketArt({ className }: { className?: string }) {
	return <Sprite className={className} src={`${BASE}/bucket.webp`} />;
}

/**
 * A seed packet: the Mann Co. sack from Mann vs. Machine, its band painted in
 * the crop's colour, with the harvest in front.
 */
export function PacketArt({
	id,
	className,
}: {
	id: string;
	className?: string;
}) {
	return (
		<Sprite
			className={className}
			src={`${BASE}/packets/${FRUITS.has(id) ? id : "squash"}.webp`}
		/>
	);
}

/** One drip of water: TF2's rain drop (effects/glowdrip). */
export function DripArt({ className }: { className?: string }) {
	return (
		<Sprite
			className={className}
			height={64}
			src={`${BASE}/fx/drip.webp`}
			width={35}
		/>
	);
}

/** The drip tank: the water tower from TF2's mining maps. */
export function TowerArt({ className }: { className?: string }) {
	return (
		<Sprite
			className={className}
			height={256}
			src={`${BASE}/tower.webp`}
			width={162}
		/>
	);
}
