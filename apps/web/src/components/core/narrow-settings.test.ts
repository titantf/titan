/// <reference types="bun" />
// With the side menu open an iPad's settings were 248px wide, beside a column
// of tabs: colour names were one letter long.
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const read = (path: string) =>
	readFileSync(new URL(path, import.meta.url), "utf8");

test("the room beside the side menu decides where the settings tabs are", () => {
	const layout = read("../../app/(site)/settings/layout.tsx");
	const wide = "md:@min-[40rem]/settings:";
	expect(layout).toContain('"@container/settings"');
	expect(layout).toContain(`${wide}grid-cols-[180px_minmax(0,1fr)]`);
	expect(layout).toContain(`${wide}block`);
	expect(read("settings-nav.tsx")).toContain(`className="${wide}hidden"`);
});
