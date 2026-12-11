// Derived awards: items a player owns by a rule (the Titan 2 legacy medal,
// flair owned by rule) rather than by a stored grant. They are announced once,
// ever: the first claim that sees one records it through `recordFound`
// (method `legacy`, unique per user and item, never expired) and claims it in
// the same step, so it shows on the website or in game, never both and never
// twice. Owners register a check with `registerDerivedAwardCheck`.
import type { FoundRefKind } from "@hype/contracts/found";
import { FoundEntryModel } from "@hype/db";

import { recordFound } from "./record";
import type { ClientSession, FoundOwner, Id } from "./types";

/** One item a player owns by rule. `itemId`: the StoreItem shown (null for flair). */
export interface DerivedAward {
	id: string;
	itemId: Id | null;
	kind: Exclude<FoundRefKind, "bank">;
}

export interface DerivedAwardCheck {
	/** Unique name of the check (for tests and logs). */
	key: string;
	/** The awards the player owns now (only what the rule grants, never a guess). */
	owned: (
		owner: FoundOwner,
		session?: ClientSession
	) => Promise<DerivedAward[]>;
}

const checks = new Map<string, DerivedAwardCheck>();

/** Add a derived-award check. One per key. */
export function registerDerivedAwardCheck(check: DerivedAwardCheck): void {
	if (checks.has(check.key)) {
		throw new Error(
			`registerDerivedAwardCheck(${check.key}): already registered`
		);
	}
	checks.set(check.key, check);
}

/** Remove a check (tests). */
export function unregisterDerivedAwardCheck(key: string): void {
	checks.delete(key);
}

/** Virtual id of a derived award the website lists before it is recorded. */
export const derivedId = (award: Pick<DerivedAward, "id" | "kind">) =>
	`derived:${award.kind}:${award.id}`;

/** Every derived award the player owns now (all checks, deduplicated). */
export async function ownedDerivedAwards(
	owner: FoundOwner,
	session?: ClientSession
): Promise<DerivedAward[]> {
	const out = new Map<string, DerivedAward>();
	// In order, one at a time: the checks may share the caller's transaction.
	for (const check of checks.values()) {
		for (const award of await check.owned(owner, session)) {
			out.set(derivedId(award), award);
		}
	}
	return [...out.values()];
}

/** Derived awards the player owns that were never recorded (so never shown). */
export async function pendingDerivedAwards(
	owner: FoundOwner,
	session?: ClientSession
): Promise<DerivedAward[]> {
	const owned = await ownedDerivedAwards(owner, session);
	if (owned.length === 0) {
		return [];
	}
	const recorded = await FoundEntryModel.find(
		{
			method: "legacy",
			"ref.id": { $in: owned.map((a) => a.id) },
			userId: owner.userId,
		},
		{ ref: 1 },
		session ? { session } : {}
	).lean<{ ref: { id: string; kind: string } }[]>();
	const known = new Set(recorded.map((r) => `${r.ref.kind}:${r.ref.id}`));
	return owned.filter((a) => !known.has(`${a.kind}:${a.id}`));
}

/**
 * Record (unseen, no notification: a claim follows at once) the given derived
 * awards of a player. The unique key makes a second or concurrent call a no-op.
 */
export async function recordDerivedAwards(
	owner: FoundOwner,
	awards: readonly DerivedAward[],
	session?: ClientSession
): Promise<number> {
	if (awards.length === 0) {
		return 0;
	}
	return await recordFound(
		{
			method: "legacy",
			recipients: [
				{
					...owner,
					refs: awards.map((a) => ({
						id: a.id,
						itemId: a.itemId,
						kind: a.kind,
					})),
				},
			],
			silent: true,
		},
		session
	);
}
