/// <reference types="bun" />
// With the side menu open an iPad's chat had 148px for the conversation: `md`
// asks the window, not the room beside the menu.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const PARTS =
	"../../../../../packages/site/src/components/social/messages/conversation-parts.tsx";
/** A pane that shows, or gets its width, by the window alone. */
const BY_WINDOW = /\b(?:md|lg):(?:block|flex|w-)/;

const read = (path: string) =>
	readFileSync(new URL(path, import.meta.url), "utf8");

describe("chat beside the open side menu", () => {
	test("the page's own width decides on one pane or two", () => {
		const shell = read("chat-shell.tsx");
		expect(read("page-skeletons.tsx")).toContain('"@container/chat flex ');
		expect(shell).toContain("flex-1 flex-col md:@min-[40rem]/chat:flex");
		expect(shell).not.toMatch(BY_WINDOW);
	});

	test("with one pane there is a way back to the list", () => {
		const back = "md:hidden md:@max-[40rem]/chat:";
		expect(read("channel-header.tsx")).toContain(`${back}inline-flex`);
		expect(read(PARTS)).toContain(`${back}inline-flex`);
		expect(read(PARTS)).toContain(`${back}block`);
	});
});
