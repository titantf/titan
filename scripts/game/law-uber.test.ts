// A contract that asks for an ÜberCharge counts a canteen's too: TF2 gives that
// one as another condition than the Medic's. `bun run game:test`.
import { expect, test } from "bun:test";

import { source } from "./sent-law-codes";

test("condition 5 in a rule is a Medic's or a canteen's ÜberCharge", () => {
	const text = source("include/titan/law/match.inc").replaceAll("\r\n", "\n");
	const start = text.indexOf("bool Law_HasCondition(");
	expect(start).toBeGreaterThan(-1);
	const body = text.slice(start, text.indexOf("\n}", start));
	expect(body).toContain("TFCond_Ubercharged &&");
	expect(body).toContain("TFCond_UberchargedCanteen");
	expect(text).toContain("!Law_HasCondition(client, p.condAll[i])");
	expect(text).toContain("(Law_HasCondition(client, p.condNone[i])");
});
