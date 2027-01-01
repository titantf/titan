/// <reference types="bun" />
import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { JumpToLatest, newMessagesLabel } from "./jump-to-latest";

const markup = (count: number) =>
	renderToStaticMarkup(
		<JumpToLatest count={count} onClick={() => undefined} />
	);

test("jump button count", () => {
	expect(newMessagesLabel(1)).toBe("1 new message");
	expect(newMessagesLabel(3)).toBe("3 new messages");
	expect(newMessagesLabel(140)).toBe("99+ new messages");
});

test("the button says what waits below, or only where it goes", () => {
	expect(markup(0)).toContain("Jump to latest");
	expect(markup(0)).not.toContain("bg-brand ");
	expect(markup(2)).toContain("2 new messages");
	expect(markup(2)).toContain("bg-brand ");
});
