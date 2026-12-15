// News mail (opt-in only): staff-written plain text. Paragraphs are split on
// blank lines and escaped; no Markdown or HTML from the body reaches the mail.
import { z } from "zod";

import { button, hero, paragraph, REASONS, renderLayout } from "./layout";
import { EmailDataError, type Template } from "./registry";

const PARAGRAPH_BREAK = /\n\s*\n/;

/** Hero size as shown: 600 wide, at most 300 tall. */
const HERO_MAX = 300;

export const newsData = z.object({
	body: z.string().trim().min(1).max(10_000),
	/**
	 * Optional hero picture staff attached (a PNG or JPG upload, https or a
	 * site path) with its pixel size, so the mail keeps the right shape.
	 */
	image: z
		.object({
			alt: z.string().trim().min(1).max(200),
			height: z.number().int().min(1).max(10_000),
			url: z.string().trim().min(1).max(500),
			width: z.number().int().min(1).max(10_000),
		})
		.nullable()
		.default(null),
	/** Site path or absolute https link for the button. */
	link: z
		.object({
			label: z.string().trim().min(1).max(60),
			url: z.string().trim().min(1).max(500),
		})
		.nullable()
		.default(null),
	title: z.string().trim().min(1).max(150),
});

export const news: Template = (data, ctx) => {
	const parsed = newsData.safeParse(data);
	if (!parsed.success) {
		throw new EmailDataError("news", parsed.error.issues);
	}
	const d = parsed.data;
	const paragraphs = d.body
		.split(PARAGRAPH_BREAK)
		.map((p) => p.replace(/\s+/g, " ").trim())
		.filter(Boolean)
		.slice(0, 30);
	return renderLayout({
		blocks: [
			...paragraphs.map(paragraph),
			...(d.link ? [button(d.link.label, d.link.url)] : []),
		],
		ctx,
		hero: d.image
			? hero({
					alt: d.image.alt,
					height: Math.min(
						HERO_MAX,
						Math.round((600 * d.image.height) / d.image.width)
					),
					src: d.image.url,
				})
			: null,
		kicker: { label: "News", tone: "blue" },
		reason: REASONS.news,
		preheader: paragraphs[0]?.slice(0, 120) ?? d.title,
		subject: d.title,
		title: d.title,
	});
};
