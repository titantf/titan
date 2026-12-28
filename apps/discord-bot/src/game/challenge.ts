// /challenge: this week's community challenge, how far everyone got, the top
// contributors and the asker's own part.
import type { ChallengeView } from "../backend-progress";
import type { PanelBlock } from "../cards/panel";
import type { Command, CommandContext } from "../context";
import { invoker, linkButton, reply } from "../interaction";
import { num, playerName, timeLeft } from "../text";
import { panelReply } from "./panel-reply";

type Week = NonNullable<ChallengeView["week"]>;

const PATH = "/contracts/community";

/** Under the week's bar: what is left, or that the goal is met. */
function goalNote(week: Week): string {
	if (week.status !== "completed") {
		return `${num(Math.max(week.goal - week.progress, 0))} to go`;
	}
	return week.overtime
		? "Goal reached. Overtime is on."
		: "Goal reached. Well played, everyone.";
}

/** The bar of Overtime: the points after the goal, up to the next stage. */
const overtimeBlock = ({
	goal,
	points,
	stage,
	stages,
}: NonNullable<Week["overtime"]>): PanelBlock => ({
	label: "Overtime",
	note:
		stage === null
			? `All ${num(stages)} stages are done. Points still count.`
			: `Stage ${num(stage)} of ${num(stages)} is next`,
	share: Math.min(points / Math.max(goal, 1), 1),
	type: "progress",
	value: `${num(points)} / ${num(goal)}`,
});

function blocksOf({ top, you }: ChallengeView, week: Week): PanelBlock[] {
	const goal = Math.max(week.goal, 1);
	const blocks: PanelBlock[] = [
		{
			label: `Week ${num(week.number)}`,
			note: goalNote(week),
			share: Math.min(week.progress / goal, 1),
			type: "progress",
			value: `${num(week.progress)} / ${num(week.goal)}`,
		},
		...(week.overtime ? [overtimeBlock(week.overtime)] : []),
		{
			items: [
				{ label: "Players", value: num(week.participants) },
				...(you
					? [
							{ label: "Your points", value: num(you.points) },
							{
								label: "Your place",
								value: you.rank ? `#${num(you.rank)}` : "None",
							},
						]
					: []),
			],
			type: "tiles",
		},
	];
	if (top.length) {
		blocks.push({
			head: "Top players",
			rows: top.map((r) => ({
				rank: r.rank,
				text: playerName(r.name),
				values: [`${num(r.points)} points`],
			})),
			type: "rows",
		});
	}
	if (!you) {
		blocks.push({
			text: "Link your Steam account with /link to see your own part here.",
			type: "text",
		});
	}
	return blocks;
}

export const challengeCommand =
	(ctx: CommandContext): Command =>
	async (i) => {
		const me = invoker(i);
		const view = await ctx.backend.challenge(me?.id ?? null);
		const { week } = view;
		if (!week) {
			return reply({
				components: [linkButton("Community contract", ctx.site(PATH))],
				content: "No community goal is running right now.",
			});
		}
		return panelReply(ctx, {
			blocks: blocksOf(view, week),
			buttons: [["Community contract", PATH]],
			name: "challenge",
			// The numbers of a private profile are for its owner only.
			private: view.you?.private === true,
			right:
				week.status === "completed" && !week.overtime
					? "Completed"
					: timeLeft(week.endsAt, ctx.now()),
			title: week.name,
		});
	};
