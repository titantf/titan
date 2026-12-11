// Quest drop check on `session.start` (ARCHITECTURE.md §13 "quests-law").
//
// The foundation owns the `session.start` handler and exposes no hook list, so
// this domain chains its step AFTER the registered handler, inside the same
// event transaction (exactly-once with the session itself). The chained
// function keeps the foundation's result unchanged.
import { sessionStart } from "@hype/game-contract";
import type { RegisteredEvent } from "../core/registry";
import { getEventHandler } from "../core/registry";
import { dropCheck } from "./quests";

const CHAINED = Symbol.for("hype.game.quests-law.sessionStartChained");

type Chained = RegisteredEvent & { [CHAINED]?: true };

export function chainSessionStartDropCheck(): void {
	const reg = getEventHandler(sessionStart.type) as Chained | undefined;
	if (!reg) {
		throw new Error("quests-law: session.start must be registered first");
	}
	if (reg[CHAINED]) {
		return;
	}
	const inner = reg.handler;
	reg.handler = async (ctx, payload, session) => {
		const result = await inner(ctx, payload, session);
		if (ctx.steamId && ctx.userId) {
			await dropCheck(
				ctx,
				{ steamId: ctx.steamId, userId: ctx.userId },
				ctx.occurredAt
			);
		}
		return result;
	};
	reg[CHAINED] = true;
}
