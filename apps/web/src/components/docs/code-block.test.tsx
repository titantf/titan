/// <reference types="bun" />

import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { CodeBlock } from "./code-block";

/** Hidden until hover on any wide screen, so also on a tablet. */
const HIDDEN_ON_A_TABLET = /[\s"]md:opacity-0[\s"]/;

test("the copy button waits for a hover only where a mouse can give one", () => {
	const html = renderToStaticMarkup(<CodeBlock>!roll</CodeBlock>);
	expect(html).toContain('aria-label="Copy the code"');
	expect(html).toContain("md:pointer-fine:opacity-0");
	expect(html).not.toMatch(HIDDEN_ON_A_TABLET);
});
