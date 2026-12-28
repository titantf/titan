/// <reference types="bun" />

// The form stops where the API would cut or refuse (#4184).
import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { RowsEditor, TextField } from "./submission-fields";
import { descriptionProblem, SUBMISSION_LIMITS } from "./submission-form-state";

const noop = () => undefined;

const rowsOf = (count: number) =>
	renderToStaticMarkup(
		<RowsEditor
			addLabel="Add stat"
			blank={{ type: "" }}
			columns={[{ key: "type", maxLength: 64, placeholder: "Type" }]}
			gridClass=""
			max={2}
			onChange={noop}
			rows={Array.from({ length: count }, () => ({ type: "Color: red" }))}
		/>
	);

describe("the limits of the submission form", () => {
	test("a text field stops at its limit", () => {
		const html = renderToStaticMarkup(
			<TextField id="name" maxLength={200} onChange={noop} value="Hat" />
		);
		expect(html.toLowerCase()).toContain('maxlength="200"');
	});

	test("rows stop at their limit, and say so", () => {
		expect(rowsOf(1)).toContain("Add stat");
		expect(rowsOf(1).toLowerCase()).toContain('maxlength="64"');
		expect(rowsOf(2)).not.toContain("Add stat");
		expect(rowsOf(2)).toContain("You can add up to 2.");
	});

	test("a description that would be cut is not sent", () => {
		const longest = "a".repeat(SUBMISSION_LIMITS.description);
		expect(descriptionProblem(longest)).toBeNull();
		// The API trims before it counts.
		expect(descriptionProblem(`${longest}\n`)).toBeNull();
		expect(descriptionProblem(`${longest}a`)).toBe(
			"Keep it to 20,000 characters."
		);
	});
});
