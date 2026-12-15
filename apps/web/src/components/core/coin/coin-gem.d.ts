import type { Group } from "three";

export const GEM_FACETS: number;
export const GEM: { color: number; emissive: number };
/** The gem as a group, upright, centred (turn it with rotation.y). */
export function buildGem(): Group;
