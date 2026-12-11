// News mail (opt-in only): staff-written plain text. Paragraphs are split on
// blank lines and escaped; no Markdown or HTML from the body reaches the mail.
import { z } from "zod";

import { button, paragraph, renderLayout } from "./layout";
import type { Template } from "./registry";
import { EmailDataError } from "./registry";

const PARAGRAPH_BREAK = /\n\s*\n/u;

export const newsData = z.object({
	body: z.string().trim().min(1).max(10_000),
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
		.map((p) => p.replace(/\s+/gu, " ").trim())
		.filter(Boolean)
		.slice(0, 30);
	return renderLayout({
		blocks: [
			...paragraphs.map(paragraph),
			...(d.link ? [button(d.link.label, d.link.url)] : []),
		],
		ctx,
		optOutLabel: "news emails",
		preheader: paragraphs[0]?.slice(0, 120) ?? d.title,
		subject: d.title,
		title: d.title,
	});
};
