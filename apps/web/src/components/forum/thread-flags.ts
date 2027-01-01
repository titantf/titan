/*
 * What a saved thread sends besides its text: the lock and pin of an admin,
 * its categories, and whether others may react. Plain functions (unit-tested).
 */
interface ThreadFlags {
	locked: boolean;
	pinned: boolean;
}

/**
 * A new thread sends both. An edited one sends only what was changed in the
 * form: another admin may have locked or pinned it since it was `opened`
 * (#4230).
 */
export function flagsToSend(
	{ locked, pinned }: ThreadFlags,
	opened?: ThreadFlags
): Partial<ThreadFlags> {
	return {
		...(locked === opened?.locked ? {} : { locked }),
		...(pinned === opened?.pinned ? {} : { pinned }),
	};
}

/**
 * The switch for reactions (#6345): on is the default, and an edit sends only
 * a change, as its menu has the same switch.
 */
export const reactionsToSend = (
	allowReactions: boolean,
	opened?: { allowReactions: boolean }
): { allowReactions?: boolean } =>
	allowReactions === (opened?.allowReactions ?? true) ? {} : { allowReactions };

/**
 * The switch of an edit that comes back from its draft. The draft keeps only a
 * change of it (`reactionsToSend`): the thread's menu may have set it since.
 */
export const reactionsFromDraft = (
	kept: { allowReactions?: boolean },
	opened: { allowReactions: boolean }
): boolean => kept.allowReactions ?? opened.allowReactions;

/**
 * The categories, unless an edit left them as they were when it `opened`:
 * staff may have moved the thread since, and that stays (#6141).
 */
export function tagsToSend(
	tagIds: string[],
	opened?: { tagIds: string[] }
): { tagIds?: string[] } {
	return opened && opened.tagIds.join() === tagIds.join() ? {} : { tagIds };
}
