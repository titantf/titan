// Transaction keys of change-stream events (./rev-changes.ts#txnKeyOf): the
// writes of one transaction share `<lsid>:<txnNumber>`.
import { describe, expect, test } from "bun:test";

import { txnKeyOf } from "./rev-changes";

describe("txnKeyOf", () => {
	test("joins the session id (hex when it is binary) and the txn number", () => {
		const id = { toString: (enc?: string) => (enc === "hex" ? "ab01" : "?") };
		expect(txnKeyOf({ _id: 1, lsid: { id }, txnNumber: 4 })).toBe("ab01:4");
		expect(txnKeyOf({ _id: 1, lsid: { id: "s" }, txnNumber: 0 })).toBe("s:0");
	});

	test("is null outside a transaction", () => {
		expect(txnKeyOf({ _id: 1 })).toBeNull();
		expect(txnKeyOf({ _id: 1, lsid: { id: "s" } })).toBeNull();
		expect(txnKeyOf({ _id: 1, lsid: { id: "s" }, txnNumber: null })).toBeNull();
	});
});
