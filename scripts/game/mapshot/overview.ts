/**
 * The top-down overview of a map, made with Source's own overview camera
 * (`cl_leveloverview <scale>`): an orthographic view straight down, centred
 * on the client's eye, `1024 * scale` world units tall (CViewRender::
 * SetUpOverView). Picture up is world +Y, picture right is world +X, so the
 * result is unrotated.
 *
 * One frame of the 1920 x 1080 window is too small for the 2048 px square,
 * so the square is shot as a grid of tiles (2 x 2 at 1080 p): each tile is
 * the middle square of one frame, the eye moved to the tile's centre, and
 * the tiles are pasted together. Positions are whole world units and the
 * scale a multiple of 1/8 unit per pixel, so the engine's integer rounding
 * of the view size changes nothing and the tiles meet without a seam.
 */
import type { Box, PlayArea, Vec3 } from "./protocol";

/** Side of the overview picture in pixels (SPEC section 3). */
export const OVERVIEW_PX = 2048;
/** Extra space around the gameplay entities: a share of the larger side, plus a fixed rim. */
export const OVERVIEW_MARGIN_SHARE = 0.08;
export const OVERVIEW_MARGIN_UNITS = 256;
/** The eye sits this far under the sky, so the sky brush itself is behind the camera. */
export const OVERVIEW_SKY_GAP = 16;
/** Steps of the scale: world units per pixel are a multiple of 1 / SCALE_STEPS. */
const SCALE_STEPS = 8;
/** cl_leveloverview's base size (OVERVIEW_MAP_SIZE in the engine). */
const ENGINE_OVERVIEW_SIZE = 1024;

export interface Frame {
	height: number;
	width: number;
}

export interface OverviewTile {
	/** Where the tile goes in the picture (pixels, top-left). */
	at: { x: number; y: number };
	/** The eye for this tile. */
	eye: Vec3;
}

export interface OverviewPlan {
	/** The middle square of each frame that becomes a tile. */
	crop: { size: number; x: number; y: number };
	/** Value for `cl_leveloverview`. */
	levelOverview: number;
	/** World X of the picture's left edge. */
	posX: number;
	/** World Y of the picture's top edge. */
	posY: number;
	/** World units per picture pixel. */
	scale: number;
	size: number;
	tiles: OverviewTile[];
}

/** The box to fit: the gameplay entities, or the world when there are none. */
export function fitBox(area: PlayArea): Box {
	return area.samples > 0 ? area.play : area.world;
}

function clampCentre(
	centre: number,
	half: number,
	lo: number,
	hi: number
): number {
	if (hi - lo <= half * 2) {
		return (lo + hi) / 2;
	}
	return Math.min(Math.max(centre, lo + half), hi - half);
}

/** Plans the overview of a map for a client window of `frame`. */
export function planOverview(
	area: PlayArea,
	frame: Frame,
	size = OVERVIEW_PX
): OverviewPlan {
	if (frame.width % SCALE_STEPS !== 0 || frame.height % SCALE_STEPS !== 0) {
		throw new Error(
			`the client window must be a multiple of ${SCALE_STEPS} pixels, got ${frame.width}x${frame.height}`
		);
	}
	const box = fitBox(area);
	const dx = box.maxs[0] - box.mins[0];
	const dy = box.maxs[1] - box.mins[1];
	const larger = Math.max(dx, dy);
	const side =
		larger + 2 * (larger * OVERVIEW_MARGIN_SHARE + OVERVIEW_MARGIN_UNITS);

	const perSide = Math.ceil(size / Math.min(frame.width, frame.height));
	if (size % perSide !== 0) {
		throw new Error(
			`a ${size} px overview does not split into ${perSide} tiles per side`
		);
	}
	const tilePx = size / perSide;
	// World units per picture pixel, rounded up to a multiple of 1/8.
	const steps = Math.max(1, Math.ceil((side / size) * SCALE_STEPS));
	const scale = steps / SCALE_STEPS;
	const span = size * scale;
	const half = span / 2;

	const cx = clampCentre(
		(box.mins[0] + box.maxs[0]) / 2,
		half,
		area.world.mins[0],
		area.world.maxs[0]
	);
	const cy = clampCentre(
		(box.mins[1] + box.maxs[1]) / 2,
		half,
		area.world.mins[1],
		area.world.maxs[1]
	);
	const posX = Math.round(cx - half);
	const posY = Math.round(cy + half);
	const eyeZ = Math.floor(area.sky - OVERVIEW_SKY_GAP);
	const tileSpan = tilePx * scale;

	const tiles: OverviewTile[] = [];
	for (let row = 0; row < perSide; row += 1) {
		for (let col = 0; col < perSide; col += 1) {
			tiles.push({
				at: { x: col * tilePx, y: row * tilePx },
				eye: [
					posX + (col + 0.5) * tileSpan,
					posY - (row + 0.5) * tileSpan,
					eyeZ,
				],
			});
		}
	}
	return {
		crop: {
			size: tilePx,
			x: (frame.width - tilePx) / 2,
			y: (frame.height - tilePx) / 2,
		},
		// The frame is frame.height pixels tall, so it shows height * scale units.
		levelOverview: (frame.height * scale) / ENGINE_OVERVIEW_SIZE,
		posX,
		posY,
		scale,
		size,
		tiles,
	};
}

/** World position of a picture pixel (for checks and the heat layer). */
export function pixelToWorld(
	plan: Pick<OverviewPlan, "posX" | "posY" | "scale">,
	x: number,
	y: number
): [number, number] {
	return [plan.posX + x * plan.scale, plan.posY - y * plan.scale];
}
