/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";

import { SearchField } from "@/components/site/search-field";

const COMPONENTS = join(import.meta.dir, "..");

const field = (value: string, pending = false) =>
	renderToStaticMarkup(
		<SearchField
			label="Search maps"
			maxLength={40}
			name="q"
			onChange={() => undefined}
			pending={pending}
			placeholder="Name or creator"
			value={value}
		/>
	);

describe("the search box above a list", () => {
	test("has a name, a hint and its limits", () => {
		const html = field("");
		expect(html).toContain('aria-label="Search maps"');
		expect(html).toContain('placeholder="Name or creator"');
		expect(html).toContain('type="search"');
		expect(html).toContain('name="q"');
		expect(html.toLowerCase()).toContain('maxlength="40"');
	});

	test("offers × only when there is text to clear", () => {
		expect(field("")).not.toContain('aria-label="Clear search"');
		expect(field("badwater")).toContain('aria-label="Clear search"');
	});

	test("shows that the list is on its way in the place of ×", () => {
		const html = field("badwater", true);
		expect(html).toContain('aria-label="Searching"');
		expect(html).not.toContain('aria-label="Clear search"');
	});
});

/**
 * A box that hides the browser's own × draws one itself. Only the shared ones
 * do that: SearchField (packages/site, which the launcher draws too), the staff
 * pages' and the item lists' (#1771).
 */
const OWN_CLEAR = ["admin/kit/controls.tsx", "items/picker/picker-search.tsx"];

test("no page draws a search box with a clear button of its own", () => {
	const own = readdirSync(COMPONENTS, { recursive: true })
		.map((file) => String(file).replaceAll("\\", "/"))
		.filter((file) => file.endsWith(".tsx") && !file.endsWith(".test.tsx"))
		.filter((file) =>
			readFileSync(join(COMPONENTS, file), "utf8").includes(
				"webkit-search-cancel-button"
			)
		)
		.sort();
	expect(own).toEqual(OWN_CLEAR);
});
