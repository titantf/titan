/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import { figures } from "./figures";
import { toPlainMarkdown } from "./markdown";

const site = (path: string) => `https://titan.example${path}`;

describe("toPlainMarkdown", () => {
	test("SiteLink becomes an absolute Markdown link", () => {
		expect(
			toPlainMarkdown(
				'Play on the <SiteLink href="/casino/coinflips">coinflips</SiteLink> page.',
				site
			)
		).toBe(
			"Play on the [coinflips](https://titan.example/casino/coinflips) page.\n"
		);
		expect(toPlainMarkdown('<SiteLink href="/plus" />', site)).toBe(
			"[https://titan.example/plus](https://titan.example/plus)\n"
		);
	});

	test("Steps, Tabs and Accordions are flattened", () => {
		const out = toPlainMarkdown(
			[
				"<Steps>",
				"<Step>",
				"",
				"### Create",
				"",
				"</Step>",
				"</Steps>",
				'<Tabs items={["One", "Two"]}>',
				'<Tab value="One">',
				"First",
				"</Tab>",
				"</Tabs>",
				"<Accordions>",
				'<Accordion title="Can I get a refund?">',
				"No.",
				"</Accordion>",
				"</Accordions>",
			].join("\n"),
			site
		);
		expect(out).toBe(
			"### Create\n\n**One**\n\nFirst\n\n**Can I get a refund?**\n\nNo.\n"
		);
	});

	test("Callouts become block quotes with their title", () => {
		const out = toPlainMarkdown(
			[
				"Intro",
				'<Callout type="warn" title="Play responsibly">',
				"  Only gamble what you can lose.",
				"  - a list item",
				"</Callout>",
				"<Callout>",
				"  Plain note.",
				"</Callout>",
			].join("\n"),
			site
		);
		expect(out).toBe(
			"Intro\n\n> **Warning: Play responsibly**\n>\n> Only gamble what you can lose.\n> - a list item\n\n> Plain note.\n"
		);
	});

	test("Cards become a link list", () => {
		const out = toPlainMarkdown(
			[
				"<Cards>",
				'  <Card title="FAQ" href="/docs/help/faq" description="Answers." />',
				'<Card title="Supply chests">',
				"Text",
				"</Card>",
				"</Cards>",
			].join("\n"),
			site
		);
		expect(out).toBe(
			"- [FAQ](/docs/help/faq) — Answers.\n\n**Supply chests**\n\nText\n"
		);
	});

	test("fenced code is left alone", () => {
		const code = '```tsx\n<Steps>\n<SiteLink href="/x">x</SiteLink>\n```';
		expect(toPlainMarkdown(code, site)).toBe(`${code}\n`);
	});

	test("Figure becomes a Markdown image with its alt text", () => {
		const page = [
			"Before.",
			"",
			'<Figure name="commit-reveal" />',
			"",
			"After.",
		];
		expect(toPlainMarkdown(page.join("\n"), site)).toBe(
			`Before.\n\n![${figures["commit-reveal"].alt}](/figures/commit-reveal.light.svg)\n\nAfter.\n`
		);
		expect(
			toPlainMarkdown('<Figure name="casino" alt="A [safe]." />', site)
		).toBe("![A safe.](/figures/casino.light.svg)\n");
	});
});
