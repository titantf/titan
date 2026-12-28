/*
 * The lock and pin an admin sends with a thread. Plain function (unit-tested).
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
