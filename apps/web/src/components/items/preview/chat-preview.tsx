// How a chat item looks in TF2's chat box: a few lines of sample chat in a
// dark see-through box, with the item's real colour or text on "You". Covers
// the dyes, name tags, the prefix divider, the *DEAD* and spectator tags and
// the join and leave messages. The line layout follows titan-chat
// (game/.../titan-chat/format.sp): front tag, dyed name, " : ", message. The
// other players and their words are sample lines, and the box says so.
import { renderEffectTemplate } from "@hype/contracts/item-effect-functions";
import { cn } from "@hype/ui/lib/utils";
import type { ReactNode } from "react";

import { effectItemOf } from "../effect-art";
import { nameTagText } from "./preview-data";

/** titan-chat's team colours (globals.sp C_TEAM_RED, C_TEAM_BLU). */
const TEAM_RED = "#B8383B";
const TEAM_BLU = "#5885A2";
/** TF2's default chat text colour. */
const CHAT_TEXT = "#FBECCB";

const HEX6 = /^#?([0-9a-f]{6})$/i;
const TWO_HEX = /^#?([0-9a-f]{6}),#?([0-9a-f]{6})$/i;

const NAME_TAG_TYPES = new Set([
	"Name Tag",
	"Limited Name Tag",
	"Signature Name Tag",
]);

const EFFECT_CHAT_TYPES = new Set([
	"Prefix Divider",
	"Dead Tag",
	"Spectator Tag",
	"Join Message",
	"Join Team Message",
	"Leave Message",
]);

export interface ChatItem {
	function?: string | null;
	name: string;
	type?: string | null;
}

/** Whether an item shows in game chat (and so gets the chat box preview). */
export function isChatItem(item: ChatItem): boolean {
	const type = (item.type ?? "").trim();
	if (type === "Chat Dye" || NAME_TAG_TYPES.has(type)) {
		return HEX6.test((item.function ?? "").trim());
	}
	if (type === "Name Dye") {
		return TWO_HEX.test((item.function ?? "").trim());
	}
	return (
		EFFECT_CHAT_TYPES.has(type) &&
		effectItemOf({ fn: item.function, type }) !== null
	);
}

const c = (color: string, text: ReactNode, key?: string) => (
	<span key={key} style={{ color }}>
		{text}
	</span>
);

/** One chat line: name part, separator, message. */
function Line({ children }: { children: ReactNode }) {
	return <p className="item-chat-line">{children}</p>;
}

function SampleLine({
	team,
	name,
	text,
}: {
	team: "red" | "blu";
	name: string;
	text: string;
}) {
	return (
		<Line>
			{c(team === "red" ? TEAM_RED : TEAM_BLU, name)}
			{c(CHAT_TEXT, ` : ${text}`)}
		</Line>
	);
}

/** The lines of the box for this item, or null when it is no chat item. */
function chatLines(item: ChatItem): { lines: ReactNode; note: string } | null {
	const type = (item.type ?? "").trim();
	const fn = (item.function ?? "").trim();
	const you = (color = TEAM_RED) => c(color, "You");

	if (type === "Chat Dye") {
		const color = `#${fn.replace("#", "")}`;
		return {
			lines: (
				<>
					<SampleLine name="Medic" team="red" text="need a dispenser here" />
					<Line>
						{you()}
						{c(CHAT_TEXT, " : ")}
						{c(color, "on my way, hold the point")}
					</Line>
					<SampleLine name="Scout" team="blu" text="gg" />
				</>
			),
			note: "Your messages in this colour.",
		};
	}
	if (type === "Name Dye") {
		const two = TWO_HEX.exec(fn);
		const red = `#${two?.[1] ?? ""}`;
		const blu = `#${two?.[2] ?? ""}`;
		return {
			lines: (
				<>
					<SampleLine name="Heavy" team="red" text="push now" />
					<Line>
						{you(red)}
						{c(CHAT_TEXT, " : ready")}
					</Line>
					<Line>
						{you(blu)}
						{c(CHAT_TEXT, " : swapped to BLU")}
					</Line>
				</>
			),
			note: "Your name on RED, then on BLU.",
		};
	}
	if (NAME_TAG_TYPES.has(type)) {
		const color = `#${fn.replace("#", "")}`;
		return {
			lines: (
				<>
					<SampleLine name="Sniper" team="blu" text="nice shot" />
					<Line>
						{c(color, `${nameTagText(item.name)} `)}
						{you()}
						{c(CHAT_TEXT, " : thanks")}
					</Line>
				</>
			),
			note: "Your tag in front of your name.",
		};
	}
	const effect = effectItemOf({ fn, type });
	if (!(effect && EFFECT_CHAT_TYPES.has(type))) {
		return null;
	}
	const text = effect.text || "Your text";
	const shown = c(effect.color, text);
	switch (type) {
		case "Prefix Divider":
			return {
				lines: (
					<>
						<SampleLine name="Pyro" team="blu" text="mmph" />
						<Line>
							{you()} {shown} {c(CHAT_TEXT, "gg")}
						</Line>
					</>
				),
				note: effect.spec.where,
			};
		case "Dead Tag":
		case "Spectator Tag":
			return {
				lines: (
					<>
						<SampleLine name="Soldier" team="red" text="medic!" />
						<Line>
							{shown} {you()}
							{c(CHAT_TEXT, " : gg")}
						</Line>
					</>
				),
				note: effect.spec.where,
			};
		default:
			// Join, Join Team and Leave Messages: one line to everyone.
			return {
				lines: (
					<>
						<SampleLine name="Engineer" team="blu" text="sentry up" />
						<Line>
							{c(
								effect.color,
								renderEffectTemplate(text, { name: "You", team: "BLU" })
							)}
						</Line>
					</>
				),
				note: effect.spec.where,
			};
	}
}

/** The chat box mock, or null when the item does not show in chat. */
export function ChatPreview({
	item,
	className,
}: {
	item: ChatItem;
	className?: string;
}) {
	const found = isChatItem(item) ? chatLines(item) : null;
	if (!found) {
		return null;
	}
	return (
		<figure className={cn("item-chat", className)}>
			<figcaption className="item-chat-label">
				<span>Chat preview</span>
				<span>Sample lines</span>
			</figcaption>
			<div className="item-chat-box">{found.lines}</div>
			<p className="item-chat-note">{found.note}</p>
		</figure>
	);
}
