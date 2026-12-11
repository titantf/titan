// The TF2 HUD base the builder compiles on: TF2's own HUD files, extracted
// once by packages/tf-hud/tools/hud-base.ts into a folder outside git
// (`TF2_HUD_BASE_DIR`). Opened on first use, so the server may start before
// the base is there; until then the routes answer 503 HUD_BASE_MISSING.

import { TF2_HUD_ERROR_CODES } from "@hype/contracts/tf2-hud";
import type { HudBase, HudDefaults } from "@hype/tf-hud/server";
import {
	describeDefaults,
	hudBaseExists,
	openHudBaseDir,
} from "@hype/tf-hud/server";

import { ENV } from "../../../env.server";
import { HttpError } from "../../../lib/errors";

export interface HudBaseSource {
	/** The opened base; throws 503 while the folder is missing. */
	base: () => HudBase;
	/** TF2's default placement of every panel, read once from the base. */
	defaults: () => HudDefaults;
	/** True once the base folder is there; never throws. */
	ready: () => boolean;
}

/** The base in `dir` (unset: never there), opened and described lazily. */
export function hudBaseSource(dir: string | undefined): HudBaseSource {
	let opened: HudBase | undefined;
	let described: HudDefaults | undefined;

	const ready = () => Boolean(opened || (dir && hudBaseExists(dir)));

	function base(): HudBase {
		if (opened) {
			return opened;
		}
		if (!(dir && ready())) {
			throw new HttpError(
				503,
				TF2_HUD_ERROR_CODES.baseMissing,
				"The HUD builder is not set up on this server yet"
			);
		}
		opened = openHudBaseDir(dir);
		return opened;
	}

	return {
		base,
		defaults: () => {
			described ??= describeDefaults(base());
			return described;
		},
		ready,
	};
}

/** This server's base (`TF2_HUD_BASE_DIR`); the routes and the flag read it. */
export const serverHudBase = hudBaseSource(ENV.TF2_HUD_BASE_DIR);
