import {
	type CommunityOvertime,
	nextOvertimeStage,
	overtimeNextText,
	overtimePercent,
} from "@hype/contracts/community-overtime";
import { fullNumber } from "@hype/contracts/number-format";
import { levelsAt } from "@hype/contracts/steps";
import { Stepper } from "@hype/site/components/steps/stepper";

/**
 * The stages after a met goal (#1970), as on the site's card: one timeline
 * from zero to the last of them (#7003).
 */
export function LiveOvertime({ overtime }: { overtime: CommunityOvertime }) {
	const text = overtimeNextText(overtime);
	const last = overtime.stages.at(-1)?.points ?? 0;
	const target = nextOvertimeStage(overtime)?.points ?? last;
	const { lead, levels } = levelsAt(
		overtime.stages.map(({ points }) => points),
		overtime.points
	);
	return (
		<div className="mt-3 rounded-xl bg-foreground/[0.06] p-3">
			<p className="flex justify-between gap-2 text-xs tabular-nums">
				<b>Overtime</b>
				<span className="text-muted-foreground">
					{fullNumber(overtime.points)} of {fullNumber(target)}
				</span>
			</p>
			<div
				aria-label="Overtime"
				aria-valuemax={100}
				aria-valuemin={0}
				aria-valuenow={Math.floor(overtimePercent(overtime))}
				aria-valuetext={`${fullNumber(overtime.points)} points. ${text}`}
				className="mt-2"
				role="progressbar"
			>
				<Stepper
					lead={lead}
					segments={levels.map(({ reached, share, state }, i) => ({
						done: state === "done",
						id: String(overtime.stages[i]?.stage),
						reached,
						share: state === "current" ? share : null,
					}))}
				/>
			</div>
			<p className="mt-2 text-xs">{text}</p>
		</div>
	);
}
