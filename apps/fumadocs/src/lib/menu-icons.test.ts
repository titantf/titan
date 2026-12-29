/// <reference types="bun" />

import { expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { icons } from "lucide-react";

const docs = join(import.meta.dirname, "../../content/docs");
const FRONTMATTER_ICON = /^---\n(?:.*\n)*?icon: (\w+)\n(?:.*\n)*?---\n/;

interface Meta {
	icon?: string;
	pages?: string[];
}

const readMeta = (path: string): Meta =>
	JSON.parse(readFileSync(path, "utf8")) as Meta;

/** The icon of a folder (its meta.json) or of a page (its frontmatter). */
function iconOf(entry: string): string | undefined {
	const meta = join(docs, entry, "meta.json");
	if (existsSync(meta)) {
		return readMeta(meta).icon;
	}
	const page = readFileSync(join(docs, `${entry}.mdx`), "utf8");
	return FRONTMATTER_ICON.exec(page)?.[1];
}

const entries = (readMeta(join(docs, "meta.json")).pages ?? []).filter(
	(entry) => !entry.startsWith("---")
);

test("every row of the docs menu has an icon of its own", () => {
	const names = entries.map(iconOf);
	expect(names).toHaveLength(entries.length);
	for (const [index, name] of names.entries()) {
		expect([entries[index], name !== undefined && name in icons]).toEqual([
			entries[index],
			true,
		]);
	}
	expect(new Set(names).size).toBe(names.length);
});
