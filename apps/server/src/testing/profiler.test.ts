// A plan check runs its reads again when the profiler kept none of them
// (#2200) or too few (#966), and still fails when there are none to keep.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mongoose } from "@hype/db";

import { testDatabaseUrl } from "./db";
import { namespaceOf, profileReads } from "./profiler";

const COLLECTION = "profiler_reads";

beforeAll(async () => {
	await mongoose.connect(testDatabaseUrl("profiler_reads"));
}, 60_000);

afterAll(async () => {
	await mongoose.connection.dropDatabase();
	await mongoose.disconnect();
}, 60_000);

/** Reads the collection, but not before call number `from`. */
function readsFrom(from: number) {
	let calls = 0;
	return {
		calls: () => calls,
		read: async () => {
			calls += 1;
			if (calls >= from) {
				await mongoose.connection.collection(COLLECTION).findOne({});
			}
			return calls;
		},
	};
}

describe("profileReads", () => {
	test("runs again when no read was recorded", async () => {
		const late = readsFrom(2);
		const { ops, result } = await profileReads(late.read, {
			ns: namespaceOf(COLLECTION),
		});
		expect(ops.length).toBeGreaterThan(0);
		expect(result).toBe(late.calls());
	});

	test("runs again when fewer reads were recorded than asked for", async () => {
		const late = readsFrom(2);
		const { ops } = await profileReads(
			async () => {
				await mongoose.connection.collection(COLLECTION).findOne({});
				await late.read();
			},
			{ ns: namespaceOf(COLLECTION) },
			(found) => found.length >= 2
		);
		expect(ops.length).toBe(2);
		expect(late.calls()).toBeGreaterThan(1);
	});

	test("gives up after three tries", async () => {
		const never = readsFrom(Number.POSITIVE_INFINITY);
		const { ops } = await profileReads(never.read, {
			ns: namespaceOf(COLLECTION),
		});
		expect(ops).toEqual([]);
		expect(never.calls()).toBe(3);
	});
});
