/// <reference types="bun" />
// Back on an Android phone closes the open drawer and keeps the page (#4582).
import { afterEach, beforeEach, describe, expect, test } from "bun:test";

import { closeOnBack } from "./drawer-back";

const KEPT = ["window", "MutationObserver"] as const;
const before = KEPT.map(
	(name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const
);

class Watcher {
	static live: Watcher[] = [];
	onclose: (() => void) | null = null;
	constructor() {
		Watcher.live.push(this);
	}
	destroy() {
		Watcher.live = Watcher.live.filter((other) => other !== this);
	}
}

/** What the phone does on Back: the newest watcher is told, once. */
function back() {
	const last = Watcher.live.pop();
	last?.onclose?.();
}

let phone = true;
let changed: () => void = () => undefined;
let keydown: ((event: unknown) => void) | undefined;

const set = (name: (typeof KEPT)[number], value: unknown) =>
	Object.defineProperty(globalThis, name, {
		configurable: true,
		value,
		writable: true,
	});

const page = (extra: object) => ({
	addEventListener: (_: string, heard: (event: unknown) => void) => {
		keydown = heard;
	},
	matchMedia: () => ({ matches: phone }),
	removeEventListener: () => {
		keydown = undefined;
	},
	...extra,
});

function drawer(open: boolean) {
	const state = { open };
	const popup = { hasAttribute: () => state.open } as unknown as HTMLElement;
	return {
		popup,
		setOpen: (next: boolean) => {
			state.open = next;
			changed();
		},
	};
}

beforeEach(() => {
	phone = true;
	Watcher.live = [];
	set("window", page({ CloseWatcher: Watcher }));
	set(
		"MutationObserver",
		class {
			constructor(heard: () => void) {
				changed = heard;
			}
			disconnect() {
				changed = () => undefined;
			}
			observe() {
				// The test says itself when the drawer opens or closes.
			}
		}
	);
});

afterEach(() => {
	for (const [name, old] of before) {
		if (old) {
			Object.defineProperty(globalThis, name, old);
		} else {
			Reflect.deleteProperty(globalThis, name);
		}
	}
});

describe("Back on a phone", () => {
	test("closes an open drawer", () => {
		let closed = 0;
		const { popup } = drawer(true);
		const stop = closeOnBack(popup, () => {
			closed += 1;
		});
		back();
		expect(closed).toBe(1);
		stop();
	});

	test("is left to the page while the drawer is closed", () => {
		const { popup, setOpen } = drawer(false);
		const stop = closeOnBack(popup, () => undefined);
		expect(Watcher.live).toHaveLength(0);
		setOpen(true);
		expect(Watcher.live).toHaveLength(1);
		setOpen(false);
		expect(Watcher.live).toHaveLength(0);
		stop();
	});

	test("asks again when the drawer stayed open", async () => {
		const { popup } = drawer(true);
		const stop = closeOnBack(popup, () => undefined);
		back();
		expect(Watcher.live).toHaveLength(0);
		await new Promise((done) => setTimeout(done, 350));
		expect(Watcher.live).toHaveLength(1);
		stop();
		expect(Watcher.live).toHaveLength(0);
	});

	test("does not close twice for Escape, which the window hears itself", () => {
		let closed = 0;
		const { popup } = drawer(true);
		const stop = closeOnBack(popup, () => {
			closed += 1;
		});
		keydown?.({ isTrusted: true, key: "Escape" });
		back();
		expect(closed).toBe(0);
		stop();
	});

	test("is not watched on a computer, or where the browser cannot tell", () => {
		phone = false;
		const { popup } = drawer(true);
		closeOnBack(popup, () => undefined)();
		expect(Watcher.live).toHaveLength(0);
		phone = true;
		set("window", page({}));
		closeOnBack(popup, () => undefined)();
		expect(Watcher.live).toHaveLength(0);
	});
});
