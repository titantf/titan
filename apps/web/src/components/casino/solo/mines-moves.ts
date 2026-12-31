// The board of Mines as a drawing (#6313): what each tile shows, and how the
// keyboard and the last ripple go over it. The server says where the mines are,
// and only once the round is over.
import { MINES_SIDE, MINES_TILES } from "@hype/contracts/mines-rules";

export interface MinesTiles {
	/** In the order they were found. */
	gems: readonly number[];
	/** The mine that ended the round. */
	hit: number | null;
	/** Where the mines were; null while the round is open. */
	layout: readonly number[] | null;
}

export type TileFace = "gem" | "mine" | null;

const rowOf = (tile: number) => Math.floor(tile / MINES_SIDE);
const columnOf = (tile: number) => tile % MINES_SIDE;

/** What the tile shows; null while it is face down. */
export function faceOf(tile: number, { gems, hit, layout }: MinesTiles) {
	if (tile === hit) {
		return "mine";
	}
	if (gems.includes(tile)) {
		return "gem";
	}
	if (layout === null) {
		return null;
	}
	return layout.includes(tile) ? "mine" : "gem";
}

/** The tile for a screen reader. */
export function tileLabel(tile: number, tiles: MinesTiles): string {
	const place = `Row ${rowOf(tile) + 1}, column ${columnOf(tile) + 1}`;
	const found = tiles.gems.indexOf(tile);
	if (tile === tiles.hit) {
		return `${place}: the mine you hit`;
	}
	if (found >= 0) {
		return `${place}: gem number ${found + 1}`;
	}
	const face = faceOf(tile, tiles);
	if (face === null) {
		return `${place}: face down`;
	}
	return `${place}: ${face}, not opened`;
}

/** Where a key moves the focus; null for a key that moves nothing. */
export function tileAfterKey(tile: number, key: string): number | null {
	const row = rowOf(tile);
	const column = columnOf(tile);
	const last = MINES_SIDE - 1;
	const at = (r: number, c: number) => r * MINES_SIDE + c;
	switch (key) {
		case "ArrowRight":
			return at(row, Math.min(last, column + 1));
		case "ArrowLeft":
			return at(row, Math.max(0, column - 1));
		case "ArrowDown":
			return at(Math.min(last, row + 1), column);
		case "ArrowUp":
			return at(Math.max(0, row - 1), column);
		case "Home":
			return at(row, 0);
		case "End":
			return at(row, last);
		default:
			return null;
	}
}

/** 0 for the tile itself, 1 for its neighbours, and so on outwards. */
export const ringFrom = (from: number, tile: number): number =>
	Math.max(
		Math.abs(rowOf(tile) - rowOf(from)),
		Math.abs(columnOf(tile) - columnOf(from))
	);

/** The tile opened last: the others turn over from there. */
export const lastOpened = ({ gems, hit }: MinesTiles): number =>
	hit ?? gems.at(-1) ?? Math.floor(MINES_TILES / 2);
