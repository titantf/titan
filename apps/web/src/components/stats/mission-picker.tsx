"use client";

import type { MissionTimeMission } from "@hype/contracts/mission-times";
import { useRouter } from "next/navigation";

import { SimpleSelect } from "@/components/admin/simple-select";

import { missionLabel, missionTimesHref } from "./mission-times";

/**
 * The mission of the board, kept in the address (`?mission=`). From an x1000
 * board it opens the next mission's x1000 board, when that has one.
 */
export function MissionPicker({
	missions,
	selected,
	x1000,
}: {
	missions: MissionTimeMission[];
	selected: string;
	x1000: boolean;
}) {
	const router = useRouter();
	return (
		<div className="mb-4">
			<SimpleSelect
				aria-label="Mission"
				className="w-full sm:w-72"
				onChange={(id) => {
					if (id !== selected) {
						router.push(missionTimesHref(id, x1000 || undefined), {
							scroll: false,
						});
					}
				}}
				options={missions.map((mission) => ({
					label: missionLabel(mission, x1000),
					value: mission.id,
				}))}
				value={selected}
			/>
		</div>
	);
}
