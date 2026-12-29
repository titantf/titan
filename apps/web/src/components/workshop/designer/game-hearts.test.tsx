/// <reference types="bun" />
// Every picture of the game draws a heart with the site's own font (#4583):
// a phone turns a plain heart into an emoji, in its own colour.
import { describe, expect, test } from "bun:test";
import { PLUS_HEART } from "@hype/contracts/role-marks";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { GeneratedItemArt } from "@/components/items/generated-art";
import { TextPropArt, textPropOf } from "@/components/items/text-prop-art";
import { NameTagText } from "@/components/name-tags/tagged-name";
import { WornTitle } from "@/components/name-tags/worn-title";

import { ChatBubbleMark } from "./chat-bubble-scene";
import {
	DeathCard,
	Gravestone,
	TargetHud,
	TitleOverBuilding,
	TitleOverHead,
} from "./game-scenes";

const TEXT = "I \u2665 TF2 \u2764\uFE0F";
const RED = "#ff0000";
const SWEEP = "sweep 7 FF0000 0000FF";
/** What a reader sees: no tags, so no aria-label either. */
const MARKUP = /<[^>]+>/g;
/** A heart without the sign that keeps it text. */
const PLAIN_HEART = /[\u2764\u2665](?!\uFE0E)/u;

const stone = textPropOf("Gravestone Message", undefined);

const PICTURES: Record<string, ReactNode> = {
	"Building Title": <TitleOverBuilding color={RED} words={TEXT} />,
	"Chat Bubble": <ChatBubbleMark phrase={TEXT} />,
	"Death Card": <DeathCard color={RED} name="Pootis" quote={TEXT} />,
	"Gravestone Message": <Gravestone name="Pootis" text={TEXT} />,
	"Hud Title": <TargetHud color={RED} name="Pootis" title={TEXT} />,
	Title: <TitleOverHead color={RED} gradient="" words={TEXT} />,
	"Title in a gradient": (
		<TitleOverHead color={RED} gradient={SWEEP} words={TEXT} />
	),
	"name tag in a gradient": (
		<NameTagText tag={{ color: "FF0000", gradient: SWEEP, text: TEXT }} />
	),
	"picture of a text item": stone ? (
		<TextPropArt color={RED} label="Gravestone" prop={stone} text={TEXT} />
	) : null,
	"picture of a title": <GeneratedItemArt kind="tag" name={`Title: ${TEXT}`} />,
	"worn title in a gradient": (
		<WornTitle title={{ gradient: SWEEP, id: "1", name: TEXT }} />
	),
};

describe("a heart in a picture of the game", () => {
	for (const [name, picture] of Object.entries(PICTURES)) {
		test(name, () => {
			const html = renderToStaticMarkup(picture);
			expect(html).toContain("Titan_Heart");
			const shown = html.replace(MARKUP, "");
			expect(shown).toContain(PLUS_HEART);
			expect(shown).not.toMatch(PLAIN_HEART);
		});
	}
});
