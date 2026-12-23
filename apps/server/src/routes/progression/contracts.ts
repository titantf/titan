// Work package: progression — contracts (legacy "jobs": job, job_available, job_run, job_task).
// Legacy had no web page (the nav linked to /contracts, contracts were taken
// in-game); these read endpoints back the "Contracts" tab of /quests.

import { contractWords } from "@hype/contracts/law-words";
import type { mongoose } from "@hype/db";
import {
	ContractModel,
	ContractOfferModel,
	ContractRunModel,
	ContractTaskModel,
	STAFF_CONTRACT_FILTER,
} from "@hype/db";
import { Hono } from "hono";

import { type AppEnv, currentUser, requireUser } from "../../lib/http";

interface TaskLean {
	_id: mongoose.Types.ObjectId;
	contractId?: mongoose.Types.ObjectId | null;
	description?: string | null;
	goal?: number | null;
	progress?: number | null;
	runId?: mongoose.Types.ObjectId | null;
}

const toTask = (t: TaskLean) => ({
	description: contractWords(t.description ?? ""),
	goal: t.goal ?? 0,
	id: String(t._id),
	progress: t.progress ?? 0,
});

export const contractsRoutes = new Hono<AppEnv>()
	/** Contracts currently offered (non-expired offers of enabled contracts). */
	.get("/", async (c) => {
		const now = new Date();
		const offers = await ContractOfferModel.aggregate<{
			_id: mongoose.Types.ObjectId;
			available: number;
			nextExpiresAt: Date;
			lastStockedAt: Date;
		}>([
			{ $match: { expiresAt: { $gt: now } } },
			{
				$group: {
					_id: "$contractId",
					available: { $sum: 1 },
					lastStockedAt: { $max: "$stockedAt" },
					nextExpiresAt: { $min: "$expiresAt" },
				},
			},
		]);
		const ids = offers.map((o) => o._id);
		const [contracts, tasks] = await Promise.all([
			// Player jobs have their own board (/api/player-contracts).
			ContractModel.find({
				_id: { $in: ids },
				enabled: true,
				...STAFF_CONTRACT_FILTER,
			}).lean(),
			ContractTaskModel.find({ contractId: { $in: ids }, runId: null })
				.sort({ _id: 1 })
				.lean<TaskLean[]>(),
		]);
		const byId = new Map(offers.map((o) => [String(o._id), o]));
		const items = contracts
			.map((contract) => {
				const offer = byId.get(String(contract._id));
				return {
					available: offer?.available ?? 0,
					description: contract.description ?? "",
					expireSeconds: contract.expireSeconds,
					id: String(contract._id),
					lastStockedAt: offer?.lastStockedAt?.toISOString() ?? null,
					legacyId: contract.legacyId ?? null,
					maxQuantity: contract.maxQuantity,
					name:
						contractWords(contract.name ?? "") ||
						`Contract #${contract.legacyId ?? String(contract._id).slice(-6)}`,
					nextExpiresAt: offer?.nextExpiresAt?.toISOString() ?? null,
					tasks: tasks
						.filter((t) => String(t.contractId) === String(contract._id))
						.map(toTask),
				};
			})
			.sort((a, b) => a.name.localeCompare(b.name));
		return c.json({ items });
	})
	/** My accepted contracts (runs created by the game plugin) with per-run tasks. */
	.get("/mine", requireUser, async (c) => {
		const user = currentUser(c);
		const runs = await ContractRunModel.find({ userId: user.id })
			.sort({ createdAt: -1 })
			.limit(50)
			.populate<{
				contractId: {
					_id: mongoose.Types.ObjectId;
					description?: string;
					legacyId?: unknown;
					name?: string;
				} | null;
			}>("contractId", { description: 1, legacyId: 1, name: 1 })
			.lean();
		const tasks = await ContractTaskModel.find({
			runId: { $in: runs.map((r) => r._id) },
		})
			.sort({ _id: 1 })
			.lean<TaskLean[]>();
		const items = runs.map((run) => {
			const runTasks = tasks
				.filter((t) => String(t.runId) === String(run._id))
				.map(toTask);
			return {
				acceptedAt: run.createdAt?.toISOString() ?? null,
				completed:
					runTasks.length > 0 && runTasks.every((t) => t.progress >= t.goal),
				contract: run.contractId
					? {
							description: run.contractId.description ?? "",
							id: String(run.contractId._id),
							name: contractWords(run.contractId.name ?? "") || "Contract",
						}
					: null,
				id: String(run._id),
				tasks: runTasks,
			};
		});
		return c.json({ items });
	});
