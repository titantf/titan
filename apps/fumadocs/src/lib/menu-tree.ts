import type { Folder, Item, Node, Root } from "fumadocs-core/page-tree";
import type { ReactNode } from "react";

/**
 * The docs menu, small enough to send with every page (#5973).
 *
 * The menu has a row for each of the 1,300 pages of the API reference, and
 * the whole menu goes to the browser with each page. As fumadocs makes it, a
 * row carries its description, its file and a drawn label: 0.85 MB a page. So
 * the server packs the reference rows to their address, title and method, and
 * the browser makes the same rows from them.
 */

/** What the menu shows of one API reference page. */
export interface Operation {
	deprecated?: boolean;
	method: string;
	title: string;
}

/** Last part of the address, title, method, and 1 for a deprecated one. */
type PackedOperation = [string, string, string, 1?];

/** API reference rows that stand together, all with addresses under `base`. */
interface PackedOperations {
	base: string;
	rows: PackedOperation[];
	type: "operations";
}

type PackedFolder = Omit<Folder, "$ref" | "children"> & {
	children: PackedNode[];
};
type PackedNode = Exclude<Node, Folder> | PackedFolder | PackedOperations;

export type PackedMenu = Omit<Root, "$ref" | "children" | "fallback"> & {
	children: PackedNode[];
	fallback?: PackedMenu;
};

/** A guide's row: without its file and description, which no menu row shows. */
function packItem({ $ref, description, ...item }: Item): Item {
	return item;
}

function packNodes(
	nodes: Node[],
	operationOf: (item: Item) => Operation | undefined
): PackedNode[] {
	const packed: PackedNode[] = [];
	for (const node of nodes) {
		if (node.type === "folder") {
			const { $ref, children, index, ...folder } = node;
			packed.push({
				...folder,
				children: packNodes(children, operationOf),
				...(index ? { index: packItem(index) } : {}),
			});
			continue;
		}
		if (node.type === "separator") {
			packed.push(node);
			continue;
		}
		const operation = operationOf(node);
		if (!operation) {
			packed.push(packItem(node));
			continue;
		}
		const cut = node.url.lastIndexOf("/") + 1;
		const base = node.url.slice(0, cut);
		const row: PackedOperation = [
			node.url.slice(cut),
			operation.title,
			operation.method,
		];
		if (operation.deprecated) {
			row.push(1);
		}
		const last = packed.at(-1);
		if (last?.type === "operations" && last.base === base) {
			last.rows.push(row);
		} else {
			packed.push({ base, rows: [row], type: "operations" });
		}
	}
	return packed;
}

/** Packs the menu; `operationOf` says what an API reference row shows. */
export function packMenu(
	{ $ref, children, fallback, ...root }: Root,
	operationOf: (item: Item) => Operation | undefined
): PackedMenu {
	return {
		...root,
		children: packNodes(children, operationOf),
		...(fallback ? { fallback: packMenu(fallback, operationOf) } : {}),
	};
}

function unpackNodes(
	nodes: PackedNode[],
	label: (operation: Operation) => ReactNode
): Node[] {
	return nodes.flatMap((node): Node[] => {
		if (node.type === "operations") {
			return node.rows.map(([page, title, method, deprecated]) => ({
				name: label({ deprecated: deprecated === 1, method, title }),
				type: "page",
				url: node.base + page,
			}));
		}
		if (node.type === "folder") {
			return [{ ...node, children: unpackNodes(node.children, label) }];
		}
		return [node];
	});
}

/** The menu as fumadocs wants it; `label` draws an API reference row. */
export function unpackMenu(
	{ children, fallback, ...root }: PackedMenu,
	label: (operation: Operation) => ReactNode
): Root {
	return {
		...root,
		children: unpackNodes(children, label),
		...(fallback ? { fallback: unpackMenu(fallback, label) } : {}),
	};
}
