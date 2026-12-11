// The real TF2 HUD base for tests, extracted by tools/hud-base.ts (bun run hud-base).
// HUD_BASE_DIR points elsewhere when the game lives somewhere else.

import type { HudBase } from "../src/base/base-dir";
import {
	DEFAULT_HUD_BASE_DIR,
	hudBaseExists,
	openHudBaseDir,
} from "../src/base/base-dir";

export const HUD_BASE_DIR = process.env.HUD_BASE_DIR ?? DEFAULT_HUD_BASE_DIR;

/** False on machines without an extracted base; those suites say so and skip. */
export const hasHudBase = hudBaseExists(HUD_BASE_DIR);

let cached: HudBase | undefined;

export function testBase(): HudBase {
	cached ??= openHudBaseDir(HUD_BASE_DIR);
	return cached;
}

export const NO_BASE_REASON = `needs the TF2 HUD base at ${HUD_BASE_DIR} (bun packages/tf-hud/tools/hud-base.ts)`;
