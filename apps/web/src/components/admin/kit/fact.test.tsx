/// <reference types="bun" />

/**
 * The facts of a report, appeal or application push the case itself down, so on
 * a phone a short one takes one line: the label with its value beside it. Only
 * a long text goes under its label.
 */

import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { Fact } from "@/components/admin/kit/fact";

const PHONE_COLUMNS = /(?:^|[\s"])grid-cols-\[/;

describe("a fact of a case", () => {
	test("has its label beside its value on a phone", () => {
		const html = renderToStaticMarkup(<Fact label="Status">Open</Fact>);
		expect(html).toMatch(PHONE_COLUMNS);
	});

	test("goes under its label on a phone when it is a long text", () => {
		const html = renderToStaticMarkup(
			<Fact label="Description" long>
				A long text
			</Fact>
		);
		expect(html).not.toMatch(PHONE_COLUMNS);
		expect(html).toContain("sm:grid-cols-");
	});
});
