/** The list while staff edit it as text, one map name per line. */
export interface WeekListDraft {
	/** The saved list the text started from. */
	base: readonly string[];
	/** A save was refused: somebody else saved the list in between. */
	refused: boolean;
	text: string;
}

const textOf = (list: readonly string[]): string => list.join("\n");

export const loadList = (saved: readonly string[]): WeekListDraft => ({
	base: saved,
	refused: false,
	text: textOf(saved),
});

export const isDirty = ({ base, text }: WeekListDraft): boolean =>
	text !== textOf(base);

/** The page read the list again: the draft follows, but typed text stays. */
export const followList = (
	draft: WeekListDraft,
	saved: readonly string[]
): WeekListDraft =>
	isDirty(draft) || textOf(saved) === textOf(draft.base)
		? draft
		: loadList(saved);

/** There is typed text, and somebody else saved the list in between. */
export const isOutdated = (
	draft: WeekListDraft,
	saved: readonly string[]
): boolean =>
	isDirty(draft) && (draft.refused || textOf(saved) !== textOf(draft.base));
