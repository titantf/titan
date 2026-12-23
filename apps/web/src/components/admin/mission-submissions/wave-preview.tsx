"use client";

// The waves of a mission sent in: what each one sends, as the Mission Maker's
// robot pictures, with its robots, tanks and credits in words.
import type { MissionSubmissionDetail } from "@hype/contracts/mission-submissions";
import { useMemo } from "react";

import { FaceTally } from "@/components/mvm/robot-face";
import { importPop } from "@/lib/mvm/pop-import";
import { tallyFaces } from "@/lib/mvm/squad";

import { waveText } from "./submission-text";

const MAX_FACES = 12;

export function WavePreview({
	detail,
}: {
	detail: Pick<MissionSubmissionDetail, "map" | "popfile" | "waveList">;
}) {
	const { map, popfile, waveList } = detail;
	// The pictures come from the file; without them the words still stand.
	const tallies = useMemo(() => {
		const read = importPop(popfile, { map });
		return read.ok
			? read.mission.waves.map((wave) =>
					tallyFaces(wave.spawns, read.mission.templates)
				)
			: [];
	}, [map, popfile]);
	return (
		<ol className="grid gap-3 sm:grid-cols-2">
			{waveList.map((wave, at) => {
				const tally = tallies[at] ?? [];
				return (
					<li
						className="grid content-start gap-2 rounded-lg bg-muted/50 p-3 text-sm"
						// biome-ignore lint/suspicious/noArrayIndexKey: a wave is its number
						key={at}
					>
						<p className="font-medium">Wave {at + 1}</p>
						{tally.length > 0 ? (
							<FaceTally max={MAX_FACES} tally={tally} />
						) : null}
						<p className="text-muted-foreground text-xs">{waveText(wave)}</p>
					</li>
				);
			})}
		</ol>
	);
}
