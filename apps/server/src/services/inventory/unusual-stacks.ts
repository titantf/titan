// The one rule for grouping copies (#1724): an Unusual copy (#1449) or a Shiny
// one (#313) never stands in the stack of the plain ones. Copies of one item
// with the same effect and the same Shiny mark are a stack of their own, so a
// list has one entry for each, and what is done to a plain stack leaves the
// marked copies alone.
//
// A list that counts from an index (./queries.ts) reads the few marked copies
// first (`unusualStacks`) and leaves them out of the plain count by `_id`
// (`withoutStacks`), as it does with presents (./present-view.ts).
import type { UnusualCopies } from "@hype/contracts/item-places";
import type { ShinyFilter } from "@hype/contracts/shiny";
import { unusualView } from "@hype/contracts/unusual-effect-list";
import type { mongoose } from "@hype/db";

import { markedCopies } from "./marked-copies";

type ObjectId = mongoose.Types.ObjectId;

/** Filter part: the copies in the same stack as one with these marks. */
export const sameStack = (
	effect: number | null | undefined,
	shiny?: boolean | null
) => ({
	shiny: shiny ? true : { $ne: true },
	unusual: effect && effect > 0 ? effect : { $not: { $gt: 0 } },
});

/** The key of a copy's stack, for copies grouped in memory. */
export const stackKey = (
	itemId: unknown,
	effect: number | null | undefined,
	shiny?: boolean | null
): string =>
	`${itemId}${effect && effect > 0 ? `:${effect}` : ""}${shiny ? ":shiny" : ""}`;

/** What a stack is told apart by, next to its item. */
export interface StackMarks {
	/** TF2's effect id; none for copies that are only Shiny. */
	effect?: number | null;
	/** Shiny copies (#313). */
	shiny?: boolean;
}

/** The copies of one item with one effect, or only Shiny, or both. */
export interface UnusualStack extends StackMarks {
	count: number;
	effect: number | null;
	/** One of them is a favourite. */
	favourite: boolean;
	/** The oldest copy: it stands for the stack, as in a plain one. */
	firstId: string;
	ids: ObjectId[];
	itemId: string;
	shiny: boolean;
}

interface StackedCopy {
	_id: ObjectId;
	favourite?: boolean | null;
	itemId: ObjectId;
	shiny?: boolean | null;
	unusual?: number | null;
}

/**
 * The Unusual and Shiny copies of `match.userId` that `match` finds, one stack
 * per item, effect and Shiny mark. A present (#1351) is in none of them, its marks would tell what
 * is inside, except the owner's own: `viewerId` is the owner and wrapped it.
 */
export async function unusualStacks(
	match: Record<string, unknown> & { userId: ObjectId },
	viewerId: ObjectId | string | null
): Promise<UnusualStack[]> {
	const owns = viewerId !== null && String(viewerId) === String(match.userId);
	const open = {
		...match,
		"wrap.by": { $in: owns ? [null, match.userId] : [null] },
	};
	const copies = await markedCopies<StackedCopy>(open, ["unusual", "shiny"], {
		favourite: 1,
		itemId: 1,
		shiny: 1,
		unusual: 1,
	});
	const stacks = new Map<string, UnusualStack>();
	for (const copy of copies) {
		const effect = unusualView(copy.unusual)?.id ?? null;
		const shiny = copy.shiny === true;
		if (effect === null && !shiny) {
			continue;
		}
		const key = stackKey(copy.itemId, effect, shiny);
		const stack = stacks.get(key);
		if (stack) {
			stack.count += 1;
			stack.favourite ||= Boolean(copy.favourite);
			stack.ids.push(copy._id);
		} else {
			stacks.set(key, {
				count: 1,
				effect,
				favourite: Boolean(copy.favourite),
				firstId: String(copy._id),
				ids: [copy._id],
				itemId: String(copy.itemId),
				shiny,
			});
		}
	}
	return [...stacks.values()];
}

/** `match` without the copies of these stacks: the plain ones. */
export function withoutStacks(
	match: Record<string, unknown>,
	stacks: readonly Pick<UnusualStack, "ids">[]
): Record<string, unknown> {
	if (stacks.length === 0) {
		return match;
	}
	const left = (match._id as { $nin?: ObjectId[] } | undefined)?.$nin ?? [];
	return {
		...match,
		_id: { $nin: [...left, ...stacks.flatMap((stack) => stack.ids)] },
	};
}

/** The Unusual filter: any effect, none, or one effect by its id. */
export const fitsUnusual = (
	effect: number | null | undefined,
	asked: string | undefined
): boolean => {
	if (!asked) {
		return true;
	}
	if (asked === "any") {
		return Boolean(effect);
	}
	return asked === "none" ? !effect : String(effect ?? "") === asked;
};

/** What a list asks of the marks of its copies. */
export interface AskedMarks {
	/** Shiny copies (#313): only them, or none of them. */
	shiny?: ShinyFilter;
	/** See `fitsUnusual`. */
	unusual?: string;
}

/** The Shiny filter: only Shiny copies, or none of them. */
export const fitsShiny = (
	shiny: boolean | null | undefined,
	asked: ShinyFilter | undefined
): boolean => !asked || (asked === "only") === Boolean(shiny);

/** Whether a stack with these marks is one the filters ask for. */
export const fitsMarks = (
	{ effect, shiny }: StackMarks,
	asked: AskedMarks
): boolean =>
	fitsUnusual(effect, asked.unusual) && fitsShiny(shiny, asked.shiny);

/** `match` narrowed to what the Unusual and Shiny filters ask for, copy by copy. */
export function askedCopies(
	match: Record<string, unknown>,
	stacks: readonly (Pick<UnusualStack, "ids"> & StackMarks)[],
	asked: AskedMarks
): Record<string, unknown> {
	// The plain copies are in no stack: they fit, or only the stacks that do.
	if (fitsMarks({}, asked)) {
		return withoutStacks(
			match,
			stacks.filter((stack) => !fitsMarks(stack, asked))
		);
	}
	const fit = stacks.filter((stack) => fitsMarks(stack, asked));
	return { ...match, _id: { $in: fit.flatMap((stack) => stack.ids) } };
}

/** How many copies of one item are Unusual, by effect; most copies first. */
export async function unusualCopiesOf(
	userId: ObjectId,
	itemId: ObjectId,
	viewerId: ObjectId | string | null
): Promise<UnusualCopies[]> {
	const stacks = await unusualStacks({ itemId, userId }, viewerId);
	// Shiny ones with an effect count with the others of that effect.
	const counts = new Map<number, number>();
	for (const { count, effect } of stacks) {
		if (effect !== null) {
			counts.set(effect, (counts.get(effect) ?? 0) + count);
		}
	}
	return [...counts]
		.flatMap(([id, count]) => {
			const effect = unusualView(id);
			return effect ? [{ count, effect }] : [];
		})
		.sort(
			(a, b) => b.count - a.count || a.effect.name.localeCompare(b.effect.name)
		);
}
