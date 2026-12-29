/// <reference types="bun" />
// The serial is the title of a copy's page. Beside the picture its column is
// narrow, so its size follows that column and not the width of the screen.
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const papers = readFileSync(join(import.meta.dir, "item-papers.tsx"), "utf8");
const title = papers.slice(papers.indexOf("<h1"), papers.indexOf("</h1>"));

test("the serial stays on one line, as wide as its column", () => {
	expect(title).toContain("formatSerial(serial)");
	expect(title).toContain("whitespace-nowrap");
	expect(title).toContain("cqi");
	expect(papers).toContain('<div className="@container">');
});
