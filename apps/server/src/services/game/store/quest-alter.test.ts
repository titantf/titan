// The Quest Alter resets the wait to replace a quest (#4193): with no wait to
// reset it is refused and kept.
//
// Run: TEST_DATABASE_URL=mongodb://127.0.0.1:27017/hype_test_game_quest_alter?replicaSet=rs0 bun test src/services/game/store/quest-alter.test.ts
import {
	beforeAll,
	beforeEach,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";

import type { App } from "../../../app";
import { setupGameTests } from "../testing/setup";
import { createSimServer } from "../testing/sim";
import {
	A,
	give,
	join,
	only,
	owned,
	QUEST_ALTER,
	questReplacedAt,
	resetStore,
	STORE_MODELS,
	seedCatalog,
} from "./test-kit";

const HOUR = 3600;

let app: App;

setDefaultTimeout(30_000);

beforeAll(async () => {
	app = await setupGameTests([...STORE_MODELS]);
}, 120_000);

beforeEach(resetStore);

test("a Quest Alter with no replace wait to reset is refused and kept", async () => {
	const ids = await seedCatalog();
	const sim = await createSimServer(app);
	await join(sim, A, 0, sim.now() - 60);
	const t0 = sim.now() - 10; // an immediate event is refused when it is much older
	const [first] = await give(A, ids.get(QUEST_ALTER));
	const [second] = await give(A, ids.get(QUEST_ALTER));
	const use = async (inventoryId: string | undefined, at: number) => {
		const row = sim.emit(
			"store.use",
			A,
			{ inventoryId },
			{ immediate: true, occurredAt: at }
		);
		const { results } = await sim.flush();
		return only(results, sim, row.seq);
	};

	// The 6 h wait is over: nothing to reset.
	await questReplacedAt(A, t0 - 7 * HOUR);
	expect((await use(first, t0)).code).toBe("QUEST_REPLACE_READY");
	expect(await owned(A, ids.get(QUEST_ALTER))).toBe(2);

	// A running wait is reset, and the next unit has nothing to do.
	await questReplacedAt(A, t0 - HOUR);
	expect((await use(first, t0 + 6)).status).toBe("applied");
	expect((await use(second, t0 + 12)).code).toBe("QUEST_REPLACE_READY");
	expect(await owned(A, ids.get(QUEST_ALTER))).toBe(1);
});
