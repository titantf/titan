/** The attack on show against the newest answer about it. */
import type {
	FortuneAttackResult,
	FortunePendingAttack,
} from "@hype/contracts/fortune";

interface AttackOnShow {
	/** The landmark the shot flies to, once picked. */
	aimed: string | null;
	pending: FortunePendingAttack;
	/** When `pending` arrived, for its countdown. */
	since: number;
}

/**
 * An attack not fired yet shows the target's map as the server last sent it;
 * one that was fired keeps the map it was fired at.
 */
export const newestAttack = <A extends AttackOnShow>(
	shown: A,
	live: FortunePendingAttack,
	now: number
): A =>
	shown.aimed !== null || shown.pending === live
		? shown
		: { ...shown, pending: live, since: now };

/**
 * What a hit that landed did to the landmark, in words. `stageBefore` is the
 * stage it stood at when the rocket was fired: a damaged one loses a stage.
 */
export function damageLine(
	hit: Pick<FortuneAttackResult, "stageAfter" | "target">,
	landmark: string,
	stageBefore: number
): string {
	const { stageAfter, target } = hit;
	if (stageAfter <= 0) {
		return `Nothing is left of ${landmark}. ${target.name} has to build it again.`;
	}
	return stageAfter < stageBefore
		? `${landmark} lost a stage and is still damaged. ${target.name} has to repair it.`
		: `${landmark} is damaged. ${target.name} has to repair it.`;
}
