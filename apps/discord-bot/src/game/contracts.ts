// /contracts: the asker's running contracts, quests and challenge packs, how
// far each one is, and the daily limits. Only ever the asker's own.
import type { ContractsView } from "../backend-progress";
import type { PanelBlock, PanelRow } from "../cards/panel";
import type { Command, CommandContext } from "../context";
import { invoker, notice } from "../interaction";
import { num, timeLeft } from "../text";
import { panelReply } from "./panel-reply";

type Board = Extract<ContractsView, { status: "ok" }>;
type Contract = Board["contracts"][number];

const KIND: Record<string, string> = {
	challenge: "Campaign contract",
	class: "Class contract",
	job: "Market contract",
	quest: "Daily contract",
	side: "Side contract",
};

const PATH = "/contracts";

function row(c: Contract, now: number): PanelRow {
	const goal = Math.max(c.goal, 1);
	return {
		note:
			c.status === "complete"
				? "Done: claim it on the website"
				: [KIND[c.kind] ?? "Contract", c.deadline && timeLeft(c.deadline, now)]
						.filter(Boolean)
						.join(" · "),
		share: Math.min(c.progress / goal, 1),
		text: c.name,
		values: [`${num(c.progress)} / ${num(c.goal)}`],
	};
}

function blocksOf(board: Board, now: number): PanelBlock[] {
	const { contracts, held, quests, side } = board;
	const blocks: PanelBlock[] = [
		{
			items: [
				{ label: "Running", value: num(held) },
				{
					label: "Daily contracts",
					value: `${num(quests.active)} / ${num(quests.max)}`,
				},
				{
					label: "Side contracts today",
					value: `${num(side.today)} / ${num(side.perDay)}`,
				},
			],
			type: "tiles",
		},
	];
	if (contracts.length) {
		blocks.push({
			...(held > contracts.length
				? {
						head: `${num(contracts.length)} of ${num(held)}, the rest on the website`,
					}
				: {}),
			rows: contracts.map((c) => row(c, now)),
			type: "rows",
		});
	} else {
		blocks.push({
			text: `No contracts running. Pick one on the website. Next restock of the board: ${timeLeft(board.nextRestockAt, now).toLowerCase()}.`,
			type: "text",
		});
	}
	return blocks;
}

export const contractsCommand =
	(ctx: CommandContext): Command =>
	async (i) => {
		const me = invoker(i);
		if (!me) {
			return notice("Could not read your Discord account.");
		}
		const board = await ctx.backend.contracts(me.id);
		if (board.status !== "ok") {
			return ctx.notLinked(
				"Your Discord is not linked to a Steam account, so there are no contracts to show."
			);
		}
		return panelReply(ctx, {
			blocks: blocksOf(board, ctx.now()),
			buttons: [["Contracts", PATH]],
			name: "contracts",
			// The numbers of a private profile are for its owner only.
			private: board.private,
			title: "Your contracts",
		});
	};
