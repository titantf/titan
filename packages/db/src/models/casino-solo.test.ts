/// <reference types="bun" />

import { expect, test } from "bun:test";

import { CasinoSoloRoundModel } from "./casino-solo";

test("a round goes a year after its end, one without an end stays", () => {
	const { schema } = CasinoSoloRoundModel;
	const expiring = schema
		.indexes()
		.filter(([, options]) => options.expireAfterSeconds !== undefined);
	expect(expiring).toHaveLength(1);
	expect(expiring[0]?.[0]).toEqual({ settledAt: 1 });
	expect(expiring[0]?.[1].expireAfterSeconds).toBe(365 * 86_400);
	// MongoDB only removes rows that have the date: a new round must not.
	expect(new CasinoSoloRoundModel({ game: "mines" }).settledAt).toBeUndefined();
});
