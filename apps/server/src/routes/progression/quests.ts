// Work package: progression — quests (legacy quests.php, load_quest_reports.php).
import type { QuestsResponse } from "@hype/contracts/progression";
import { ProfileModel, QuestModel, QuestReportModel } from "@hype/db";
import {
	pageQuerySchema,
	pageResult,
	parsePage,
} from "@hype/db/lib/pagination";
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../../lib/http";
import { notFound, objectId, requireRole, validate } from "../../lib/http";
import {
	activeQuests,
	allQuests,
	reportedQuests,
	toQuestSummary,
} from "../../services/progression/quests";

export const questsRoutes = new Hono<AppEnv>()
	/** Everything quests.php showed: active (when signed in), disabled, reported, gallery. */
	.get("/", async (c) => {
		const user = c.get("user");
		const [quests, reported, active] = await Promise.all([
			allQuests(),
			reportedQuests(),
			user
				? activeQuests(user.id, (user.steamId as string | undefined) ?? null)
				: Promise.resolve(null),
		]);
		const body: QuestsResponse = {
			active,
			disabled: quests.filter((q) => !q.enabled),
			gallery: quests.filter((q) => q.enabled),
			reported,
			signedIn: Boolean(user),
		};
		return c.json(body);
	})
	/** Staff view of the in-game reports of one quest (legacy had no auth + XSS). */
	.get(
		"/:id/reports",
		requireRole("mod"),
		validate("param", z.object({ id: objectId })),
		validate("query", pageQuerySchema.partial()),
		async (c) => {
			const { id } = c.req.valid("param");
			const page = parsePage(
				{ ...c.req.valid("query"), limit: c.req.valid("query").limit ?? 25 },
				{ defaultLimit: 25 }
			);
			const quest = await QuestModel.findById(id).lean();
			if (!quest) {
				throw notFound("Quest not found");
			}
			const [rows, total] = await Promise.all([
				QuestReportModel.find({ questId: quest._id })
					.sort({ createdAt: -1 })
					.skip(page.skip)
					.limit(page.limit)
					.lean(),
				QuestReportModel.countDocuments({ questId: quest._id }),
			]);
			const steamIds = [...new Set(rows.map((r) => r.steamId).filter(Boolean))];
			const profiles = await ProfileModel.find(
				{ steamId: { $in: steamIds } },
				{ avatar: 1, name: 1, steamId: 1 }
			).lean();
			const bySteam = new Map(profiles.map((p) => [p.steamId, p]));
			const items = rows.map((r) => {
				const reporter = bySteam.get(r.steamId ?? "");
				return {
					createdAt: (r.createdAt ?? new Date(0)).toISOString(),
					description: r.description ?? "",
					id: String(r._id),
					legacyId: r.legacyId ?? null,
					reporter: {
						avatar: reporter?.avatar ?? "",
						name: reporter?.name ?? "",
						steamId: r.steamId ?? "",
					},
				};
			});
			return c.json({
				quest: toQuestSummary(quest),
				...pageResult(items, total, page),
			});
		}
	);
