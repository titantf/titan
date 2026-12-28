// The reply of a game command: the panel as an image card, and the same
// content as an embed for when no card can be drawn (cards/deliver.ts).
import type { CardCurrency } from "../cards/currency";
import type { PanelBlock, PanelRow, PanelSpec } from "../cards/panel";
import type { CommandContext } from "../context";
import {
	escapeName,
	escapeText,
	flag,
	type InteractionResponse,
	linkButtons,
	reply,
} from "../interaction";

export interface PanelReply {
	blocks: PanelBlock[];
	/** Link buttons, at most five. The first one is the title's link too. */
	buttons: [label: string, path: string][];
	/**
	 * Message text sent with the card or the embed. Discord timestamps here
	 * (`discordTime`) show in each reader's own zone; a card image cannot.
	 */
	content?: string;
	/** File name of the card without its ending. */
	name: string;
	/** Only the asker sees the reply. */
	private?: boolean;
	right?: string | null;
	title: string;
}

const DESCRIPTION_MAX = 4000;

/** The amount in words: message text has no icon, and XP needs its name. */
const inWords = (value: string, currency?: CardCurrency) =>
	currency === "xp" ? `${value} XP` : value;

const rowValues = ({ currency, values = [] }: PanelRow) =>
	values.map((v, i) => (i === values.length - 1 ? inWords(v, currency) : v));

const line = (r: PanelRow) =>
	[
		`${r.rank === undefined ? "" : `**${r.rank}.** `}${flag(r.flag)}${(r.sentence ? escapeText : escapeName)(r.text)}`,
		...rowValues(r),
		...(r.note ? [escapeText(r.note)] : []),
	].join(" · ");

/** One block as message text. */
function blockText(b: PanelBlock): string {
	switch (b.type) {
		case "hero":
			return [
				`${flag(b.flag)}**${escapeName(b.name)}**`,
				...b.lines.map(escapeText),
				...(b.figure
					? [
							`${b.figure.label} ${[b.figure.value, b.figure.note].filter(Boolean).join(" ")}`,
						]
					: []),
			].join("\n");
		case "progress":
			return [
				`${escapeText(b.label)} · ${inWords(b.value, b.currency)}`,
				...(b.note ? [escapeText(b.note)] : []),
			].join("\n");
		case "rows":
			return [
				...(b.head ? [`**${escapeText(b.head)}**`] : []),
				...b.rows.map(line),
			].join("\n");
		case "text":
			return escapeText(b.text);
		default:
			return b.items
				.map((t) => `${t.label} **${escapeText(t.value)}**`)
				.join(" · ");
	}
}

export function panelReply(
	ctx: Pick<CommandContext, "color" | "site" | "siteHost">,
	p: PanelReply
): InteractionResponse {
	const [first] = p.buttons;
	const title = [p.title, p.right].filter(Boolean).join(" · ");
	const card: PanelSpec = {
		blocks: p.blocks,
		kind: "panel",
		name: p.name,
		private: p.private === true,
		right: p.right ?? null,
		site: ctx.siteHost,
		title: p.title,
	};
	return {
		...reply(
			{
				...(p.content ? { content: p.content } : {}),
				...(p.buttons.length
					? {
							components: [
								linkButtons(
									...p.buttons.map(([label, path]): [string, string] => [
										label,
										ctx.site(path),
									])
								),
							],
						}
					: {}),
				embeds: [
					{
						color: ctx.color,
						description: p.blocks
							.map(blockText)
							.join("\n\n")
							.slice(0, DESCRIPTION_MAX),
						title: escapeText(title),
						...(first ? { url: ctx.site(first[1]) } : {}),
					},
				],
			},
			p.private
		),
		card,
	};
}
