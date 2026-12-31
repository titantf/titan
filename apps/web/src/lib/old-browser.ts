// Functions that browsers from before 2024 lack and the site uses.
//
// Chrome 109 is the last one for Windows 7 and 8.1, and old Android phones
// stay on what they came with. Without `toSorted` every page there ended on
// the error screen. Next.js fills in nothing after its own list, so the few
// that our code calls are added here, only where the browser has none. The
// file is in the first load of every route: add what is used, no more.

type Methods = Record<string, (...args: never[]) => unknown>;

/** Adds what `target` lacks; what the browser has itself always stays. */
export function addMissing(target: object, methods: Methods): void {
	for (const [name, value] of Object.entries(methods)) {
		if (!(name in target)) {
			Object.defineProperty(target, name, {
				configurable: true,
				value,
				writable: true,
			});
		}
	}
}

/** A pair of halves reads as one character with `u`, so only a lone one matches. */
const LONE_HALF = /[\uD800-\uDFFF]/u;

/** Chrome 110, Safari 16, Firefox 115. */
export const arrayMethods = {
	toReversed(this: unknown[]) {
		return [...this].reverse();
	},
	toSorted(this: unknown[], compare?: (a: unknown, b: unknown) => number) {
		return [...this].sort(compare);
	},
	toSpliced(this: unknown[], ...change: [number, number, ...unknown[]]) {
		const copy = [...this];
		copy.splice(...change);
		return copy;
	},
};

/** Chrome 111, Safari 16.4, Firefox 119. */
export const stringMethods = {
	isWellFormed(this: string) {
		return !LONE_HALF.test(this);
	},
};

/** Chrome 119, Safari 17.4, Firefox 121. */
export const promiseMethods = {
	withResolvers() {
		let resolve: unknown;
		let reject: unknown;
		const promise = new Promise((yes, no) => {
			resolve = yes;
			reject = no;
		});
		return { promise, reject, resolve };
	},
};

/** Chrome 120, Safari 17, Firefox 115. */
export const urlMethods = {
	canParse(address: string, base?: string) {
		try {
			return Boolean(new URL(address, base));
		} catch {
			return false;
		}
	},
};

addMissing(Array.prototype, arrayMethods);
addMissing(String.prototype, stringMethods);
addMissing(Promise, promiseMethods);
addMissing(URL, urlMethods);
