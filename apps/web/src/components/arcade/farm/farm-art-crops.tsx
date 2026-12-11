/**
 * Titan Farm art: each crop at its four stages (Seedling, Tree, Fruit,
 * Harvest), rendered from Team Fortress 2's own plant models in the backpack
 * icon style. Sprouts are the island detail plants, the middle stages the
 * swamp grass, spike plant and island leaves, the ripe crop its own model:
 * the harvest pumpkins, the island cabbage plant, the farm corn rows, the
 * golden field grass, the island flower for the peppers. Every stage is one
 * 480 x 520 WebP with the plant's foot at (240, 492), so a new stage swaps in
 * on the spot. Sources and the render pipeline: apps/web/ART-CREDITS.md.
 */

export type FarmStage = 0 | 1 | 2 | 3;

/** What the stake sign calls each stage. */
export const FARM_STAGE_NAMES = [
	"Seedling",
	"Tree",
	"Fruit",
	"Harvest",
] as const;

/** The crops with art; an id the art does not know draws as squash. */
const CROPS = new Set([
	"cabbage",
	"corn",
	"peppers",
	"pumpkin",
	"squash",
	"wheat",
]);

/** The picture of crop `id` at `stage`, in public/arcade/farm/tf2/crops. */
export function cropSrc(id: string, stage: FarmStage) {
	return `/arcade/farm/tf2/crops/${CROPS.has(id) ? id : "squash"}-${stage}.webp`;
}

/** The crop `id` at `stage`. */
export function CropArt({
	id,
	stage,
	className,
}: {
	id: string;
	stage: FarmStage;
	className?: string;
}) {
	return (
		// biome-ignore lint/performance/noImgElement: a 10 to 40 KB static sprite that swaps per stage; next/image adds nothing here.
		<img
			alt=""
			aria-hidden="true"
			className={className}
			decoding="async"
			draggable={false}
			height={520}
			src={cropSrc(id, stage)}
			width={480}
		/>
	);
}
