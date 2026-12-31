/** What happens to a member's saved designs (#1630). Pure. */
import type { PieceKind } from "@hype/contracts/flair-piece-id";
import type {
	LOOK_PIECE_NAME_MAX,
	LookPiece,
	LookPieceBody,
	LookPieces,
} from "@hype/contracts/look-pieces";

import { type DesignState, INITIAL_DESIGN, lookId } from "./designer-state";

/** Written out: the contract brings its checks (zod) along. */
const NAME_MAX: typeof LOOK_PIECE_NAME_MAX = 40;

/** An item name as the name of a saved design, which is shorter. */
export const pieceName = (name: string): string =>
	name.slice(0, NAME_MAX).trim();

/** What has to be done before the design on the page can be worn. */
export type KeepPlan =
	{ id: string; step: "save" | "wear" } | { step: "create" | "full" };

/** The saved design that is open on the page, if it is still there. */
export const openPiece = (
	{ pieces }: LookPieces,
	{ editing }: DesignState,
	kind: PieceKind
): LookPiece | undefined => pieces.find(({ id }) => id === editing[kind]);

/** `open`: the saved design on the page. */
export function keepPlan(
	{ limit, pieces }: LookPieces,
	open: LookPiece | undefined,
	{ name, piece }: LookPieceBody
): KeepPlan {
	if (open) {
		const same = open.piece === piece && open.name === name;
		return { id: open.id, step: same ? "wear" : "save" };
	}
	const twin = pieces.find((saved) => saved.piece === piece);
	if (twin) {
		return { id: twin.id, step: "wear" };
	}
	return { step: pieces.length >= limit ? "full" : "create" };
}

/** Opening another design would lose what is on the page. */
export function isUnsaved(
	list: LookPieces,
	state: DesignState,
	kind: PieceKind
): boolean {
	const piece = lookId(state, kind, false);
	return (
		piece !== lookId(INITIAL_DESIGN, kind, false) &&
		!list.pieces.some((saved) => saved.piece === piece)
	);
}

/** The list with one design changed, or added at the end. */
export function withSaved(list: LookPieces, piece: LookPiece): LookPieces {
	const known = list.pieces.some(({ id }) => id === piece.id);
	return {
		...list,
		pieces: known
			? list.pieces.map((old) => (old.id === piece.id ? piece : old))
			: [...list.pieces, piece],
	};
}
