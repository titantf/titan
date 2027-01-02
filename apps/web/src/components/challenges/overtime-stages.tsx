import {
	type CommunityOvertime,
	nextOvertimeStage,
	overtimeStageText,
} from "@hype/contracts/community-overtime";
import { levelsAt } from "@hype/contracts/steps";
import { CheckIcon } from "lucide-react";
import { useId } from "react";

import { Num } from "@/components/core/num";
import { Timeline } from "@/components/steps/timeline";
import { CommunityRewardTiles, type RewardArt } from "./community-reward-tiles";
import "@/community.css";

/**
 * What each stage of Overtime gives (#1970), on a timeline (#7003): its points
 * above, its chests in pictures and words below.
 */
export function OvertimeStages({
	art,
	overtime,
}: {
	art: RewardArt;
	overtime: CommunityOvertime;
}) {
	const titleId = useId();
	const { points, stages } = overtime;
	const next = nextOvertimeStage(overtime);
	const { lead, levels } = levelsAt(
		stages.map((stage) => stage.points),
		points
	);
	return (
		<section aria-labelledby={titleId} className="cg-card">
			<h3 className="font-bold text-base" id={titleId}>
				Overtime stages
			</h3>
			<p className="mt-1 text-muted-foreground text-sm">
				The goal is met, and the week goes on. Every point from now on fills the
				next stage. One point of your own in Overtime is enough to get them all:
				a stage pays when it is reached, and the ones reached before your first
				point pay when the week ends.
			</p>
			<Timeline
				className="mt-3 [--tl-min:8.5rem]"
				label="Overtime stages"
				lead={lead}
				stops={stages.flatMap((stage, i) => {
					const level = levels[i];
					return level
						? [
								{
									...level,
									id: String(stage.stage),
									over: (
										<>
											<span className="block font-semibold text-sm">
												Stage {stage.stage}
											</span>
											<span className="text-muted-foreground tabular-nums">
												{stage === next ? (
													<>
														<b className="text-foreground">
															<Num value={points} />
														</b>{" "}
														/{" "}
													</>
												) : null}
												<Num value={stage.points} /> points
											</span>
										</>
									),
									under: (
										<div className="flex flex-col items-end gap-2">
											<CommunityRewardTiles
												art={art}
												reward={{ chests: stage.chests, gems: 0 }}
											/>
											<p className="font-semibold text-sm">
												{overtimeStageText(stage)}
											</p>
											{level.state === "next" ? null : (
												<p className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-400">
													<CheckIcon aria-hidden="true" className="size-3" />
													Reached
												</p>
											)}
										</div>
									),
								},
							]
						: [];
				})}
			/>
		</section>
	);
}
