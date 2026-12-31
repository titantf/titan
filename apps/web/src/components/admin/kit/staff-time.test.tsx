/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { StaffTime } from "./staff-time";

const DAY = "2026-12-28T21:04:00.000Z";
const words = (html: string) => html.replace(/<[^>]+>/g, "");

describe("StaffTime", () => {
	test("puts how long ago under the date in a column", () => {
		expect(renderToStaticMarkup(<StaffTime date={DAY} />)).toContain("block");
	});

	test("keeps both in the line of text it stands in", () => {
		const html = renderToStaticMarkup(<StaffTime date={DAY} line />);
		expect(words(html)).toContain(" · ");
		expect(html).not.toContain("block");
	});

	test("says so when there is no date", () => {
		expect(words(renderToStaticMarkup(<StaffTime date={null} line />))).toBe(
			"Never"
		);
	});
});
