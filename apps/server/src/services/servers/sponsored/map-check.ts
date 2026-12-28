// The file check of a map a sponsor handed in (titantf/titan#672), part of the
// `map-adds` job: every byte is read once, by the check a map of staff gets
// too (../map-adds/check). Nothing is unpacked or run. What passes waits for
// staff with its SHA-256, and only those bytes can go to servers; what does
// not is refused, and the uploader is told the reason.
import { SPONSORED_MAP_REASON_MAX } from "@hype/contracts/sponsored-map-uploads";
import { SponsoredMapUploadModel, type SponsoredMapUploadRow } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import type { JobContext } from "../../../jobs/types";
import { errorMessage } from "../../../lib/errors";
import { alertStaff, DISCORD_COLORS } from "../../support/discord";
import { checkFile } from "../map-adds/check";
import { MapAddRefused } from "../map-adds/errors";
import { readFile, removeParts } from "../map-adds/parts";
import { Stopped, whileAllowed } from "../map-adds/step";
import { openSince, tellUploader } from "./map-shared";

const BATCH = 25;

type Checked = "refused" | "waiting";

/** What the file check found: hashes in the order of the files, or why not. */
async function readFiles(
	{ _id, files }: SponsoredMapUploadRow,
	signal: AbortSignal
): Promise<{ problem: string } | { sha256: string[] }> {
	const sha256: string[] = [];
	try {
		for (const file of files) {
			sha256.push(
				// biome-ignore lint/performance/noAwaitInLoops: one file in memory at a time
				await checkFile(file, whileAllowed(readFile(String(_id), file), signal))
			);
		}
	} catch (error) {
		if (error instanceof MapAddRefused) {
			return { problem: error.message };
		}
		throw error;
	}
	return { sha256 };
}

async function checkOne(
	row: SponsoredMapUploadRow,
	signal: AbortSignal
): Promise<Checked> {
	const result = await readFiles(row, signal);
	const mine = { _id: row._id, state: "checking" as const };
	if ("problem" in result) {
		const reason = result.problem.slice(0, SPONSORED_MAP_REASON_MAX);
		await withTransaction(async (session) => {
			const { modifiedCount } = await SponsoredMapUploadModel.updateOne(
				mine,
				{ $set: { decidedAt: new Date(), reason, state: "refused" } },
				{ session }
			);
			// Not for a map that was deleted, or refused by staff, meanwhile.
			if (modifiedCount > 0) {
				await tellUploader(
					row,
					"Your map was refused",
					`${row.map}: ${reason}`,
					session
				);
			}
		});
		await removeParts(String(row._id), row.files).catch(() => null);
		return "refused";
	}
	const { modifiedCount } = await SponsoredMapUploadModel.updateOne(mine, {
		$set: {
			files: row.files.map((file, at) => ({
				...file,
				sha256: result.sha256[at] ?? "",
			})),
			state: "waiting",
		},
	});
	// Once per map: a second run finds no row that is still being checked.
	if (modifiedCount > 0) {
		alertStaff({
			color: DISCORD_COLORS.created,
			path: "/admin/servers/map-adds",
			title: `A sponsor uploaded a map: ${row.map}`,
		});
	}
	return "waiting";
}

export async function checkSponsoredMaps({
	log,
	signal,
}: Pick<JobContext, "log" | "signal">) {
	const rows = await SponsoredMapUploadModel.find({
		createdAt: { $gt: openSince() },
		state: "checking",
	})
		.sort({ submittedAt: 1 })
		.limit(BATCH)
		.lean<SponsoredMapUploadRow[]>();
	const counts = { refused: 0, waiting: 0 };
	for (const row of rows) {
		if (signal.aborted) {
			break;
		}
		try {
			// biome-ignore lint/performance/noAwaitInLoops: one map at a time (memory)
			counts[await checkOne(row, signal)] += 1;
		} catch (error) {
			if (error instanceof Stopped) {
				break;
			}
			// The storage did not answer: the next run looks again.
			log("a sponsor's map was not checked", {
				error: errorMessage(error),
				id: String(row._id),
			});
		}
	}
	return counts;
}
