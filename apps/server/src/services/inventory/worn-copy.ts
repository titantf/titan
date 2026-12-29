// Which copy of a worn item is the one shown, when its owner has several. The
// loadout slot remembers the copy its owner picked (#1621). A slot from before
// that, or one whose copy is gone, knows only the item: then an Unusual copy
// (#1449) comes first, then one with a style (#1678), then the one its owner
// changed last with a tool item (a Paint Can #1357, a Title Resizer #1676),
// else the first. The site's title (../titles/equipped.ts), its loadout and the
// game's loadout section (../game/items/loadout-section.ts) all ask here, so they
// never pick two copies.
import { hasAnyStyle } from "./style-view";

type When = Date | string | null | undefined;

/** The fields of a copy the choice is read from. */
export interface WornCandidate {
	paint?: { at?: When; key: string; spec: string } | null;
	styles?: readonly string[] | null;
	titleSize?: { at?: When; percent: number } | null;
	unusual?: number | null;
}

const ms = (at: When): number => new Date(at ?? 0).getTime();

/** When the owner last changed the copy with a tool, ms (-1 when never). */
const changedAt = ({ paint, titleSize }: WornCandidate): number =>
	Math.max(
		paint?.key && paint.spec ? ms(paint.at) : -1,
		titleSize?.percent ? ms(titleSize.at) : -1
	);

/** Whether `copy` is shown rather than `kept`. */
export const wornBefore = (
	copy: WornCandidate,
	kept: WornCandidate
): boolean => {
	const unusual = Number(Boolean(copy.unusual)) - Number(Boolean(kept.unusual));
	const styled = Number(hasAnyStyle(copy)) - Number(hasAnyStyle(kept));
	const first = unusual || styled;
	return first === 0 ? changedAt(copy) > changedAt(kept) : first > 0;
};

/**
 * The copy that is worn, of `copies` (one owner's copies of one item, oldest
 * first): the `picked` one while it is among them, else the first by
 * `wornBefore`.
 */
export function wornCopyOf<T extends WornCandidate & { _id: unknown }>(
	copies: readonly T[],
	picked?: unknown
): T | undefined {
	const wanted = picked ? String(picked) : null;
	let kept: T | undefined;
	for (const copy of copies) {
		if (String(copy._id) === wanted) {
			return copy;
		}
		if (!kept || wornBefore(copy, kept)) {
			kept = copy;
		}
	}
	return kept;
}
