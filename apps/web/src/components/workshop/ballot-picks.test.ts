/// <reference types="bun" />
import { expect, test } from "bun:test";

import { stillOffered } from "./ballot-picks";

test("a ballot leaves out answers the vote no longer has", () => {
	const options = [{ id: "new-a" }, { id: "new-b" }];
	expect(stillOffered(["old-a", "new-b"], options)).toEqual(["new-b"]);
	expect(stillOffered(["old-a"], options)).toEqual([]);
	expect(stillOffered(["new-b", "new-a"], options)).toEqual(["new-b", "new-a"]);
});
