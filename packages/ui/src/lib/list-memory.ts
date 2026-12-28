// What a list remembers between visits: its sort, grouping, filters and view
// switches (titantf/titan#1623). One list, one entry in localStorage
// (`titan.list.<key>`), each choice saved under the name and in the words of
// its address parameter. Search text and the page number are never kept.
//
//   const SHOP_LIST = defineList("shop", {
//     sort: oneOf(["new", "price"], "new"),
//     sale: flag(),
//   });
//
// Read it in a component with `useListMemory` (hooks/use-list-memory.ts).
// Pure besides the storage it is given (bun-tested in list-memory.test.ts).

/** One choice: its default, and how it is written in an address. */
export interface Choice<V> {
	fallback: V;
	/** The value of a saved or linked text; undefined when it is not one. */
	read: (text: string) => V | undefined;
	write: (value: V) => string;
}

/** One of a fixed set of words or numbers. */
export const oneOf = <V extends number | string>(
	values: readonly V[],
	fallback: NoInfer<V>
): Choice<V> => ({
	fallback,
	read: (text) => values.find((value) => String(value) === text),
	write: String,
});

/** A switch, off by default. */
export const flag = (fallback = false): Choice<boolean> => ({
	fallback,
	read: (text) => (text === "1" || text === "0" ? text === "1" : undefined),
	write: (value) => (value ? "1" : "0"),
});

const WORD_MAX = 200;

/** A word from a set only the server knows ("" for all), checked by `valid`. */
export const word = (
	valid: (text: string) => boolean = () => true,
	fallback = ""
): Choice<string> => ({
	fallback,
	read: (text) =>
		text === "" || (text.length <= WORD_MAX && valid(text)) ? text : undefined,
	write: (value) => value,
});

/** Several words, none by default. Words that are not valid are left out. */
export const words = (
	valid: (text: string) => boolean = () => true
): Choice<readonly string[]> => ({
	fallback: [],
	read: (text) => [
		...new Set(
			text
				.split(",")
				.filter((part) => part && part.length <= WORD_MAX && valid(part))
		),
	],
	write: (value) => value.join(","),
});

type Choices<T> = { [K in keyof T]: Choice<T[K]> };
type Params = Pick<URLSearchParams, "get">;
type Store = Pick<Storage, "getItem" | "setItem">;

export const LIST_MEMORY_PREFIX = "titan.list.";

/** This browser's storage; null on the server and where it is blocked. */
function browserStore(): Store | null {
	try {
		return typeof window === "undefined" ? null : window.localStorage;
	} catch {
		return null;
	}
}

function parseTexts(raw: string | null): Record<string, unknown> {
	try {
		const parsed: unknown = raw ? JSON.parse(raw) : null;
		return parsed && typeof parsed === "object" && !Array.isArray(parsed)
			? (parsed as Record<string, unknown>)
			: {};
	} catch {
		return {};
	}
}

export interface ListMemory<T extends object> {
	defaults: T;
	/** What a link asks for; null when it says nothing about this list. */
	fromLink: (params: Params) => Partial<T> | null;
	isDefault: (values: T) => boolean;
	key: string;
	/** What was saved here, without what is no longer valid. */
	read: (store?: Store | null) => Partial<T>;
	/** Forget every choice. */
	reset: (store?: Store | null) => void;
	/** Save the choices in `change`; the other saved ones stay. */
	save: (change: Partial<T>, store?: Store | null) => void;
	/** The address parameters of `values`: null for a choice at its default. */
	toParams: (values: T) => Record<string, string | null>;
}

export function defineList<T extends object>(
	key: string,
	choices: Choices<T>,
	{
		linkedBy = [],
		notKept = [],
		old,
	}: {
		/** Other parameters that make an address a link to one view (`q`). */
		linkedBy?: readonly string[];
		/** Choices for this visit only: never saved. */
		notKept?: readonly (string & keyof T)[];
		/** Choices saved before this helper, as texts of `choices`. */
		old?: (store: Store) => Record<string, string | null>;
	} = {}
): ListMemory<T> {
	// Inside, a choice's value has no type of its own: only `choices` reads and
	// writes it.
	const kinds = Object.entries(choices) as [string, Choice<unknown>][];
	const storageKey = LIST_MEMORY_PREFIX + key;
	const visitOnly = new Set<string>(notKept);

	/** The text of a value that is not the default; null for the default. */
	const textOf = (choice: Choice<unknown>, value: unknown) => {
		const text = choice.write(value);
		return text === choice.write(choice.fallback) ? null : text;
	};

	const valuesOf = (source: (name: string) => unknown): Partial<T> => {
		const values: Record<string, unknown> = {};
		for (const [name, choice] of kinds) {
			const text = source(name);
			const value = typeof text === "string" ? choice.read(text) : undefined;
			if (value !== undefined) {
				values[name] = value;
			}
		}
		return values as Partial<T>;
	};

	const toParams = (values: Partial<T>) => {
		const all = values as Record<string, unknown>;
		return Object.fromEntries(
			kinds.map(([name, choice]) => [
				name,
				all[name] === undefined ? null : textOf(choice, all[name]),
			])
		);
	};

	const read = (store: Store | null = browserStore()): Partial<T> => {
		try {
			const raw = store?.getItem(storageKey) ?? null;
			const texts: Record<string, unknown> =
				raw === null && store && old ? old(store) : parseTexts(raw);
			return valuesOf((name) => texts[name]);
		} catch {
			return {};
		}
	};

	/** Defaults are left out, so a default that changes later is followed. */
	const write = (values: Partial<T>, store: Store | null) => {
		const texts = Object.fromEntries(
			Object.entries(toParams(values)).filter(
				([name, text]) => text !== null && !visitOnly.has(name)
			)
		);
		try {
			store?.setItem(storageKey, JSON.stringify(texts));
		} catch {
			// Storage is blocked or full: the choice holds for this visit.
		}
	};

	return {
		defaults: Object.fromEntries(
			kinds.map(([name, choice]) => [name, choice.fallback])
		) as T,
		fromLink: (params) => {
			const values = valuesOf((name) => params.get(name));
			const asked =
				Object.keys(values).length > 0 ||
				linkedBy.some((name) => params.get(name) !== null);
			return asked ? values : null;
		},
		isDefault: (values) =>
			Object.values(toParams(values)).every((text) => text === null),
		key,
		read,
		reset: (store = browserStore()) => write({}, store),
		save: (change, store = browserStore()) =>
			write({ ...read(store), ...change }, store),
		toParams,
	};
}

/** Marks the part of a page that waits for its saved choices. */
export const LIST_MEMORY_ATTRIBUTE = "data-list-memory";

/**
 * The server cannot read localStorage, so its HTML shows a list the default
 * way. This script runs in <head>, before the first paint: a list with saved
 * choices, whose address asks for nothing else, stays unseen until React has
 * put them back. Plain ES5: it is not compiled. After 3 seconds the list
 * shows in any case.
 */
export const LIST_MEMORY_SCRIPT = [
	"(function(){try{",
	`var p=${JSON.stringify(LIST_MEMORY_PREFIX)},q=new URLSearchParams(location.search),c=[];`,
	"for(var i=0;i<localStorage.length;i++){",
	"var k=localStorage.key(i);",
	"if(!k||k.indexOf(p)!==0||!/^[a-z0-9-]+$/.test(k.slice(p.length)))continue;",
	"var v=JSON.parse(localStorage.getItem(k)||'{}'),n=Object.keys(v);",
	"if(!n.length||n.some(function(x){return q.has(x)}))continue;",
	`c.push('[${LIST_MEMORY_ATTRIBUTE}="'+k.slice(p.length)+'"]')}`,
	"if(!c.length)return;",
	'var s=document.createElement("style");s.id="list-memory";',
	's.textContent=c.join(",")+"{visibility:hidden;animation:list-memory 0s linear 3s forwards}@keyframes list-memory{to{visibility:visible}}";',
	"document.head.appendChild(s)",
	"}catch(e){}})()",
].join("");
