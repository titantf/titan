// What every farm action runs with: the transaction, the server's clock, the
// RNG and, for game events, the hooks that report value flow to the game API
// (server budgets, hot snapshot values, section revs).

import type { EventCtx } from "../game/core/registry";
import type { Session } from "./plot";
import type { FarmRng } from "./rolls";

export interface FarmGameHooks {
	budget: (field: "creditsOutCents" | "itemsOut" | "xpOut", n: number) => void;
	/** The game event itself: it pays the levels a harvest reaches. */
	event: EventCtx;
	hot: (path: string, value: number) => void;
	touch: (section: "inventory") => void;
}

export interface FarmCtx {
	/** Present on game events only. */
	game?: FarmGameHooks;
	now: Date;
	rng: FarmRng;
	session: Session;
	/** Where the action came from (stored on harvests). */
	source: "game" | "web";
}
