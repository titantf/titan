/*
 * What a saved thread sends besides its text: the lock and pin of an admin,
 * and its categories. Plain functions (unit-tested).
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
 * The categories, unless an edit left them as they were when it `opened`:
 * staff may have moved the thread since, and that stays (#6141).
 */
export function tagsToSend(
	tagIds: string[],
	opened?: { tagIds: string[] }
): { tagIds?: string[] } {
	return opened && opened.tagIds.join() === tagIds.join() ? {} : { tagIds };
}
