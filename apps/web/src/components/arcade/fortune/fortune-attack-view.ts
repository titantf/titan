/** The attack on show against the newest answer about it. */
import type { FortunePendingAttack } from "@hype/contracts/fortune";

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
