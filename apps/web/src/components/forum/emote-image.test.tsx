/// <reference types="bun" />
// A reaction is 16px: it draws the small copy of an emote, as the chat does.
import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { ReactionImage } from "@/components/social/reactions/reaction-image";

const draw = (src: string | null) =>
	renderToStaticMarkup(<ReactionImage name="dance" src={src} />);

test("an emote of the old site comes as a small copy", () => {
	expect(draw("https://media.titan.tf/legacy/discord/dance.gif")).toContain(
		'src="/img/v1/64/media/legacy/discord/dance.gif.webp"'
	);
});

test("the picture of another host comes as it is", () => {
	expect(draw("https://i.redd.it/dance.gif")).toContain(
		'src="https://i.redd.it/dance.gif"'
	);
});

test("an emote without a picture draws the smile", () => {
	expect(draw(null)).toContain("data-emote-fallback");
});
