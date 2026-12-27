// The rotation for the plugin's chat (#871): the target of the running turn,
// when the next takes over and today's order, all from the clock and the
// legends still standing (@hype/contracts/legends-rotation). Times are unix
// seconds. A beaten legend does not come back by itself (#1975), so with none
// standing there is no target and the servers announce no turn.
import {
	LEGEND_NUMERALS,
	rotationNextTurn,
	rotationSchedule,
	rotationTurnAt,
} from "@hype/contracts/legends-hunt";
import type { LegendsGameResponse } from "@hype/game-contract";

interface TargetBoss {
	beatenAt: Date | null;
	name: string;
	slot: number;
}

const numeralOf = (slot: number) => LEGEND_NUMERALS[slot - 1] ?? "I";
const unix = (at: Date) => Math.floor(at.getTime() / 1000);

/** The running turn's target, or null once the hunt is over or every legend is beaten. */
export function gameTarget(
	bosses: readonly TargetBoss[],
	endsAt: Date,
	now: Date
): LegendsGameResponse["target"] {
	if (endsAt <= now || bosses.every((b) => b.beatenAt)) {
		return null;
	}
	const turn = rotationTurnAt(now, bosses);
	const next = rotationNextTurn(turn, bosses);
	const nameOf = (slot: number) =>
		bosses.find((b) => b.slot === slot)?.name ?? numeralOf(slot);
	const boss = bosses.find((b) => b.slot === turn.slot);
	return {
		defeated: Boolean(boss?.beatenAt),
		endsAt: unix(turn.endsAt),
		name: nameOf(turn.slot),
		next: {
			name: nameOf(next.slot),
			numeral: numeralOf(next.slot),
			slot: next.slot,
		},
		numeral: numeralOf(turn.slot),
		slot: turn.slot,
		today: rotationSchedule(now, bosses).map((t) => ({
			numeral: numeralOf(t.slot),
			slot: t.slot,
			startsAt: unix(t.startsAt),
		})),
	};
}
