// The quest events: pin, replace (cooldown, Quest Alter) and report.
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import {
	GameQuestDefModel,
	mongoose,
	PlayerQuestModel,
	QuestReportModel,
} from "@hype/db";

import type { App } from "../../../app";
import { runEventTransaction } from "../core/tx";
import { clearGameDb, setupGameTests } from "../testing/setup";
import { createSimServer } from "../testing/sim";
import {
	activeQuests,
	hold,
	joined,
	noDrop,
	profileOf,
	quest,
	questsSection,
	run,
} from "./quests-law.fixtures";

const A = "76561198000004321";
const B = "76561198000000001";

let app: App;

beforeAll(async () => {
	app = await setupGameTests([
		"BattlepassProgress",
		"BattlepassReward",
		"Campaign",
		"Contract",
		"ContractRun",
		"LawModule",
		"PlayerQuest",
		"Quest",
		"QuestReport",
	]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
});

/* ---------------------------------- events ---------------------------------- */

describe("quests.pin / quests.replace / quests.report", () => {
	test("pin toggles one active quest; foreign quests are NOT_FOUND", async () => {
		const q = await quest();
		const sim = await createSimServer(app);
		await joined(sim, A, B);
		await noDrop(A);
		const id = await hold(A, q);
		const foreign = await hold(B, q);
		const ok = await run(sim, "quests.pin", A, {
			pinned: true,
			playerQuestId: id,
		});
		expect(ok?.status).toBe("applied");
		expect((await PlayerQuestModel.findById(id).lean())?.pinned).toBe(true);
		const bad = await run(sim, "quests.pin", A, {
			pinned: true,
			playerQuestId: foreign,
		});
		expect(bad?.status).toBe("rejected");
		expect(bad?.code).toBe("NOT_FOUND");
		expect((await questsSection(sim, A)).items[0]?.pinned).toBe(true);
	});

	test("replace (same gamemode) swaps the quest, then enforces the 6 h cooldown; Quest Alter resets it", async () => {
		const q = await quest({ type: "PvP" });
		const same = await quest({ type: "PvP" });
		await quest({ type: "Co-Op" });
		await quest({ type: "Co-Op" });
		const sim = await createSimServer(app);
		await joined(sim, A);
		await noDrop(A);
		await PlayerQuestModel.deleteMany({ steamId: A });
		const id = await hold(A, q);

		const row = sim.emit(
			"quests.replace",
			A,
			{ mode: "same", playerQuestId: id },
			{ immediate: true }
		);
		const { responses } = await sim.flush({ concurrent: 3 });
		const results = responses.map((r) =>
			r.body?.results.find((x) => x.id === sim.eventId(row.seq))
		);
		const applied = results.find((r) => r?.status === "applied");
		expect(applied).toBeDefined();
		const result = applied?.result as {
			quest: { questId: string };
			replacedId: string;
		};
		expect(result.replacedId).toBe(id);
		expect(result.quest.questId).toBe(String(same));
		expect((await PlayerQuestModel.findById(id).lean())?.status).toBe(3);
		expect(await activeQuests(A)).toHaveLength(1);

		const [active] = await activeQuests(A);
		const cooled = await run(sim, "quests.replace", A, {
			mode: "different",
			playerQuestId: String(active?._id),
		});
		expect(cooled?.code).toBe("COOLDOWN");

		const p = await profileOf(A);
		const { alterQuest } = await import("./index");
		await runEventTransaction(async (session) => {
			const ctx = {
				occurredAt: new Date(),
				session,
				touch: () => undefined,
			} as unknown as Parameters<typeof alterQuest>[0];
			await alterQuest(ctx, String(p?.userId));
		});
		const again = await run(sim, "quests.replace", A, {
			mode: "different",
			playerQuestId: String(active?._id),
		});
		expect(again?.status).toBe("applied");
		const [swapped] = await activeQuests(A);
		const def = await GameQuestDefModel.findOne({
			questId: swapped?.questId,
		}).lean();
		expect(def?.type).toBe("Co-Op");
		const section = await questsSection(sim, A);
		expect(section.replaceAvailableAt).toBeGreaterThan(sim.now());
	});

	test("replace with no candidate is NO_QUEST_AVAILABLE and keeps the quest", async () => {
		const q = await quest({ type: "PvP" });
		const sim = await createSimServer(app);
		await joined(sim, A);
		await noDrop(A);
		await PlayerQuestModel.deleteMany({ steamId: A });
		const id = await hold(A, q);
		const res = await run(sim, "quests.replace", A, {
			mode: "same",
			playerQuestId: id,
		});
		expect(res?.code).toBe("NO_QUEST_AVAILABLE");
		expect((await PlayerQuestModel.findById(id).lean())?.status).toBe(0);
	});

	test("report stores a cleaned QuestReport once", async () => {
		const q = await quest();
		const sim = await createSimServer(app);
		await joined(sim, A);
		const row = sim.emit("quests.report", A, {
			message: "  too <b>hard</b>  ",
			questId: String(q),
		});
		await sim.flush({ duplicate: true });
		expect(sim.outbox.find((r) => r.seq === row.seq)).toBeUndefined();
		const reports = await QuestReportModel.find({ steamId: A }).lean();
		expect(reports).toHaveLength(1);
		// Stored as plain text (rendered escaped by the website).
		expect(reports[0]?.description).toBe("too <b>hard</b>");
		const unknown = await run(sim, "quests.report", A, {
			message: "x",
			questId: String(new mongoose.Types.ObjectId()),
		});
		expect(unknown?.code).toBe("NOT_FOUND");
	});
});
