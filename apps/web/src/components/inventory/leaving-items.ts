export interface LeavingItems {
	/** The action failed: the item can be pressed again. */
	release: (id: string) => void;
	subscribe: (listener: () => void) => () => void;
	/** Locks an item for one sell or delete; false when it is locked already. */
	take: (id: string) => boolean;
	view: () => ReadonlySet<string>;
}

/**
 * The items that quicksell and quick delete are taking out of the inventory.
 * Many can be under way at once, so each one has its own lock. An item that
 * is gone keeps it: the list may still show it for a moment.
 */
export function createLeaving(): LeavingItems {
	const listeners = new Set<() => void>();
	let ids: ReadonlySet<string> = new Set();
	const show = (next: ReadonlySet<string>) => {
		ids = next;
		for (const listener of listeners) {
			listener();
		}
	};
	return {
		release: (id) => {
			const next = new Set(ids);
			if (next.delete(id)) {
				show(next);
			}
		},
		subscribe: (listener) => {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
		take: (id) => {
			if (ids.has(id)) {
				return false;
			}
			show(new Set(ids).add(id));
			return true;
		},
		view: () => ids,
	};
}
