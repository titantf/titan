// One-off: normalise legacy LAW module parameters into `filter`
// (`@hype/game-contract` LawFilter) on Challenge and ContractTask documents
// (ARCHITECTURE.md §11.3, §15.1 item 6). Quests carry no legacy parameters.
//
//   bun run apps/server/scripts/game/backfill-law-filters.ts [--dry-run] [--force]
//
// Idempotent: documents that already have a `filter` are skipped unless --force.
// Unknown legacy tokens are reported (they stay in the original fields).
import {
	ChallengeModel,
	ContractTaskModel,
	createDb,
	mongoose,
} from "@hype/db";
import { parseLegacyLawParameters } from "@hype/game-contract";

const dryRun = process.argv.includes("--dry-run");
const force = process.argv.includes("--force");
const url = process.env.DATABASE_URL;
if (!url) {
	console.error("DATABASE_URL is required");
	process.exit(1);
}
await createDb({ DATABASE_URL: url });

const unknownTokens = new Map<string, number>();
const note = (tokens: string[]) => {
	for (const t of tokens) {
		unknownTokens.set(t, (unknownTokens.get(t) ?? 0) + 1);
	}
};

let challenges = 0;
for await (const c of ChallengeModel.find(
	force ? {} : { filter: { $exists: false } }
)
	.select("parameters map")
	.lean()
	.cursor()) {
	const { filter, unknown } = parseLegacyLawParameters(
		c.parameters ?? "",
		c.map ?? ""
	);
	note(unknown);
	if (!dryRun) {
		await ChallengeModel.updateOne({ _id: c._id }, { $set: { filter } });
	}
	challenges += 1;
}

let tasks = 0;
for await (const t of ContractTaskModel.find(
	force ? {} : { filter: { $exists: false } }
)
	.select("data")
	.lean()
	.cursor()) {
	const data = (t.data ?? {}) as Record<string, unknown>;
	const parameters = String(data.parameters ?? data.module_parameters ?? "");
	const map = String(data.map ?? data.module_map ?? "");
	const gamemode = String(data.gamemode ?? data.module_gamemode ?? "");
	const { filter, unknown } = parseLegacyLawParameters(
		parameters,
		map,
		gamemode
	);
	note(unknown);
	if (!dryRun) {
		await ContractTaskModel.updateOne({ _id: t._id }, { $set: { filter } });
	}
	tasks += 1;
}

console.log(
	JSON.stringify(
		{
			challenges,
			contractTasks: tasks,
			dryRun,
			unknownTokens: Object.fromEntries(
				[...unknownTokens].sort((a, b) => b[1] - a[1])
			),
		},
		null,
		2
	)
);
await mongoose.disconnect();
