// Saving an edit names the last change the form was opened with (#6062).
import { expect, test } from "bun:test";

import { initialState, toEditBody } from "./submission-form-state";

test("an edit sends the last line of the changelog it was opened with", () => {
	const form = { ...initialState(), changeTitle: "New text" };
	const opened = { changelogs: [{ id: "first" }, { id: "last" }] } as never;
	expect(toEditBody(form, opened)).toMatchObject({
		changelog: { title: "New text" },
		lastChangeId: "last",
	});
});

test("one without a changelog sends null, so a first edit still counts", () => {
	expect(toEditBody(initialState(), { changelogs: [] }).lastChangeId).toBe(
		null
	);
});
