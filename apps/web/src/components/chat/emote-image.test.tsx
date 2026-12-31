import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { EmoteImage } from "@/components/chat/emote-text";

const draw = (src: string, width?: 128) =>
	renderToStaticMarkup(<EmoteImage name="dance" src={src} width={width} />);

describe("EmoteImage", () => {
	test("draws a small copy of an emote of the old site", () => {
		const legacy = "https://media.titan.tf/legacy/discord/dance.gif";
		expect(draw(legacy)).toContain(
			'src="/img/v1/64/media/legacy/discord/dance.gif.webp"'
		);
		expect(draw(legacy, 128)).toContain("/img/v1/128/media/legacy/");
	});

	test("draws the picture of another host as it is, once it is on the screen", () => {
		const html = draw("https://i.redd.it/dance.gif");
		expect(html).toContain('src="https://i.redd.it/dance.gif"');
		expect(html).toContain('loading="lazy"');
	});
});
