// Text as the old titan.tf site left it, one sample per way it renders
// badly, for the legacy-markup, legacy-mentions, feed and forum render tests.
// Same shape as the importer writes (packages/migrate: `message` columns;
// forum rows go through unescapeLegacy, feed rows are fixed on read by
// legacyAwareText); no production data. Real titan.tf posts are the RAW
// samples in social/content-text.test.ts and db/lib/legacy-content.test.ts.
//
// FEED values are raw `message` fields of imported feed posts and comments:
// still JS-escaped (`\n`, `\"`, `\'`), as the importer stored them. FORUM
// values are imported forum rows, unescaped once at import, so what is left
// is what the old site had escaped twice.

/** Raw imported feed post / comment text. */
export const LEGACY_FEED = {
	/** A line break escaped twice: `\n` text after the first unescape. */
	doubleEscapedBreak: String.raw`GG everyone!\\nSee you all next wipe`,
	/** Quotes escaped twice. */
	doubleEscapedQuotes: String.raw`He said \\\"gg ez\\\" and ragequit`,
	/** HTML entities the old forms stored instead of the characters. */
	entities:
		"Trading &quot;Strange Rocket Launcher&quot;, don&#039;t lowball &gt;:(",
	/** A named quote block, the reply under it. */
	quoteNamed: String.raw`[quote=Hazard]anyone up for mge?[/quote]\nsure, give me 10 mins`,
	/** A quote inside a quote. */
	quoteNested:
		"[quote=Mia][quote]first![/quote]no, second[/quote]third, obviously",
	/** A `> ` line quoted only itself on the old site. */
	quoteLine: String.raw`> Servers restart tonight at 8\nok thanks for the heads up`,
	/** A titled spoiler. */
	spoilerTitled:
		"Finished the campaign [spoiler=Ending]the medic was the spy all along[/spoiler]",
	/** Upper case spoiler that was never closed. */
	spoilerUnclosed: "Answer to the riddle: [SPOILER]a payload cart",
	/** A spoiler running over two paragraphs, opened mid-line. */
	spoilerParagraphs: String.raw`Patch notes leaked [spoiler]new map: cp_titan\n\nnew hat: the Crown[/spoiler] enjoy`,
	/** `=` instead of the editor's `: `. */
	colorEquals: "[color=red]WARNING[/color] do not trade with this guy",
	/** A colour the old site never had. */
	colorUnknown: "[color: purple]Happy birthday Mia![/color]",
	/** A colour inside another. */
	colorNested: "[color: red]red [color: blue]blue[/color] red again[/color]",
	/** A colour over two paragraphs, closed twice. */
	colorParagraphs: String.raw`[color: green]Event starts Friday\n\nPrizes: 3 keys[/color][/color]`,
	/** A mention of an old name with a space, and trailing punctuation. */
	mentionSpaces: "thanks @home invasion for the carry! and @Mia.",
	/** The old editor's mention by numeric user id. */
	mentionLegacyId: "@4821 check your trade offers",
	/** Emotes: one the table knows, one with a dead URL, one unknown. */
	emotes: "nice shot :gg: :kappa: :notanemote:",
	/** Old tags inside code stay as written. */
	codeSpan: "type `[color=red]text[/color]` to get red text",
	/** HTML typed into a post stays text. */
	rawHtml: "<script>alert(1)</script> [color=red]<b>hi</b>[/color]",
} as const;

/** Imported forum thread / comment text (unescaped once at import). */
export const LEGACY_FORUM = {
	/** What was escaped twice: `\n` and `\"` text. */
	doubleEscaped: String.raw`First line\nSecond line with \"quotes\"`,
	/** A quote block with the reply on the next line. */
	quote: "[quote=Bob]who has the event key?[/quote]\nme, pm me",
	/** A spoiler over two paragraphs. */
	spoilerParagraphs: "[spoiler]part one\n\npart two[/spoiler]",
	/** British spelling, `=` and a capital letter. */
	colour: "[colour=Orange]Event tonight[/colour]",
	/** Mentions with a space and by legacy id. */
	mentions: "ty @home invasion and @4821.",
	/** Emotes: one the table knows, one with a dead URL. */
	emotes: "gg :gg: :kappa:",
} as const;

/** Players the mentions above name, as `resolveLegacyMentions` returns them. */
export const LEGACY_MENTIONS = new Map([
	["home invasion", { name: "home invasion", steamId: "76561198000000001" }],
	["4821", { name: "Hazard", steamId: "76561198000000002" }],
	["mia", { name: "Mia", steamId: "76561198000000003" }],
]);

/** Emote rows: a working one and one whose upload expired on Discord. */
export const LEGACY_EMOTES = [
	{ image: "https://media.titan.tf/emotes/gg.png", name: "gg" },
	{
		image:
			"https://cdn.discordapp.com/attachments/774245036170412074/1078879635665850398/kappa.png",
		name: "kappa",
	},
] as const;
