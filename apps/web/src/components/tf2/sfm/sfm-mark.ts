// Where the merc stands on a set: his mark. A set opens with him on its
// own spot, facing front; from there he can be put anywhere on the floor
// and turned any way. Each set keeps its own mark. No React here.

import { normalizeFacing } from "@hype/tf-stage";

/** The one merc of a call sheet, by his id in the scene. */
export const LEAD = "lead";

export interface Mark {
	/** Radians about the upright; 0 faces the front of the set. */
	facing: number;
	/** Metres from the set's spot; y is the floor's height there. */
	position: [number, number, number];
}

export const ON_THE_SPOT: Mark = { facing: 0, position: [0, 0, 0] };

/** Each set's own mark, by stand id. A set not in it is on its spot. */
export type Marks = Readonly<Record<string, Mark>>;

export function markOf(marks: Marks, standId: string): Mark {
	return marks[standId] ?? ON_THE_SPOT;
}

/** How far he stands from the set's spot, in metres. */
export function metresOff(mark: Mark): number {
	return Math.hypot(...mark.position);
}

const NEAR = 0.005;

/** True while he stands on the spot, facing front, as the set opened. */
export function isOnTheSpot(mark: Mark): boolean {
	return metresOff(mark) < NEAR && Math.abs(mark.facing) < NEAR;
}

/** His facing as whole degrees from -179 to 180, for a readout. */
export function facingDegrees(facing: number): number {
	const degrees = Math.round((normalizeFacing(facing) * 180) / Math.PI);
	return degrees === -180 ? 180 : degrees;
}

/** "1.4 m" or "23 m": a distance short enough for a button's side. */
export function metresLabel(metres: number): string {
	return `${metres < 10 ? metres.toFixed(1) : Math.round(metres)} m`;
}
