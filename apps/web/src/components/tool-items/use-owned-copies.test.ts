/// <reference types="bun" />
// The windows of the tool items list every copy, not only the first page (#4639).
import { afterAll, afterEach, expect, spyOn, test } from "bun:test";

import { api } from "@/lib/api-client";

import { readOwnCopies } from "./use-owned-copies";

const get = spyOn(api, "get");
afterEach(() => {
	get.mockReset();
});
// The other test files of the run read with the same client.
afterAll(() => get.mockRestore());

test("every page is read, and a copy that moved to the next page is one row", async () => {
	const pages = [["a", "b"], ["b", "c"], ["d"]];
	get.mockImplementation((_path: string, query?: object) => {
		const { page } = query as { page: number };
		return Promise.resolve({
			items: (pages[page - 1] ?? []).map((id) => ({ id })),
			pages: pages.length,
		}) as never;
	});
	const rows = await readOwnCopies({ tool: "tag" });
	expect(rows.map(({ id }) => id)).toEqual(["a", "b", "c", "d"]);
	expect(get).toHaveBeenCalledTimes(3);
	expect(get.mock.calls[0]?.[1]).toMatchObject({
		mode: "inspect",
		tool: "tag",
	});
});
