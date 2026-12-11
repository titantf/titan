// The KeyValues document model. Order and duplicate keys are kept: in .res
// files a key can repeat with different [conditions], and block order is
// draw and merge order.

export interface KvPair {
	/** Platform condition without brackets, like "$WIN32" or "!$X360". */
	condition?: string;
	key: string;
	value: string | KvPair[];
}

export interface KvDirective {
	kind: "base" | "include";
	path: string;
}

export interface KvDocument {
	/** #base and #include lines, in file order. */
	directives: KvDirective[];
	/** Top level pairs; a .res file has one root block, a manifest too. */
	pairs: KvPair[];
}

export function isBlock(pair: KvPair): pair is KvPair & { value: KvPair[] } {
	return Array.isArray(pair.value);
}

/** KeyValues names compare without case. */
export function sameKey(a: string, b: string): boolean {
	return a.toLowerCase() === b.toLowerCase();
}

/** The first pair with this key (KeyValues lookups ignore case). */
export function findPair(
	pairs: readonly KvPair[],
	key: string
): KvPair | undefined {
	return pairs.find((pair) => sameKey(pair.key, key));
}

/** The first block with this key. */
export function findBlock(
	pairs: readonly KvPair[],
	key: string
): KvPair[] | undefined {
	const pair = pairs.find((entry) => sameKey(entry.key, key) && isBlock(entry));
	return pair && isBlock(pair) ? pair.value : undefined;
}

/** Follows a path of block keys down from a list of pairs. */
export function findPath(
	pairs: readonly KvPair[],
	path: readonly string[]
): KvPair[] | undefined {
	let current: KvPair[] | undefined = pairs as KvPair[];
	for (const key of path) {
		current = current ? findBlock(current, key) : undefined;
	}
	return current;
}

/** The value of the first leaf with this key. */
export function findValue(
	pairs: readonly KvPair[],
	key: string
): string | undefined {
	const pair = pairs.find(
		(entry) => sameKey(entry.key, key) && !isBlock(entry)
	);
	return pair && typeof pair.value === "string" ? pair.value : undefined;
}

/** The single root block of a .res style document. */
export function rootBlock(doc: KvDocument): KvPair & { value: KvPair[] } {
	const root = doc.pairs.find(isBlock);
	if (!root) {
		throw new Error("Document has no root block");
	}
	return root;
}

export function leaf(key: string, value: string, condition?: string): KvPair {
	return condition ? { condition, key, value } : { key, value };
}

export function block(key: string, value: KvPair[]): KvPair {
	return { key, value };
}
