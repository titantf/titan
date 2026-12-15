/**
 * `:codes:` in old titan.tf posts that no emote picture exists for any more.
 *
 * A standard code (`:sob:`) becomes the emoji. A deleted emote, or one whose
 * picture is gone, shows its name in italics instead of the raw code. Codes
 * the emote table can draw are left for the renderer; addresses and code
 * spans are left as typed.
 */

const CODE_SPLIT_RE = /(```[\s\S]*?```|`[^`\n]*`)/;
/** An address (skipped), or a `:code:` with at least one letter (group 1). */
const EMOTE_RE =
	/https?:\/\/[^\s<>()[\]]+|:(?=\d*[A-Za-z_])([A-Za-z0-9_]{1,32}):/g;
const WORD_RE = /\w/;
/** What may not touch the italic marks around a name. */
const TIGHT_RE = /[\w*:]/;

/** The standard codes players typed, and the other common ones. */
const EMOJI: Record<string, string> = {
	angry: "😠",
	b: "🅱️",
	blush: "😊",
	clap: "👏",
	confused: "😕",
	cookie: "🍪",
	cool: "😎",
	crab: "🦀",
	cry: "😢",
	disappointed: "😞",
	eggplant: "🍆",
	expressionless: "😑",
	eyes: "👀",
	facepalm: "🤦",
	fire: "🔥",
	flushed: "😳",
	frowning: "☹️",
	grin: "😁",
	grinning: "😀",
	gun: "🔫",
	heart: "❤️",
	heart_eyes: "😍",
	hugging: "🤗",
	information: "ℹ️",
	information_source: "ℹ️",
	innocent: "😇",
	joy: "😂",
	kissing_heart: "😘",
	laughing: "😆",
	moyai: "🗿",
	neutral_face: "😐",
	ok_hand: "👌",
	open_mouth: "😮",
	pensive: "😔",
	pray: "🙏",
	rage: "😡",
	rofl: "🤣",
	rolling_eyes: "🙄",
	scream: "😱",
	shrug: "🤷",
	skull: "💀",
	smile: "😄",
	smiley: "😃",
	smiling_imp: "😈",
	smirk: "😏",
	sob: "😭",
	star: "⭐",
	stuck_out_tongue: "😛",
	sunglasses: "😎",
	sweat_smile: "😅",
	tada: "🎉",
	thinking: "🤔",
	thumbsdown: "👎",
	thumbsup: "👍",
	unamused: "😒",
	upside_down: "🙃",
	warning: "⚠️",
	wave: "👋",
	weary: "😩",
	white_check_mark: "✅",
	wink: "😉",
	x: "❌",
	yum: "😋",
};

const escapeName = (name: string) => name.replaceAll("_", "\\_");

function convert(text: string, drawn: (name: string) => boolean): string {
	let end = -1;
	return text.replace(EMOTE_RE, (all, name: string | undefined, at: number) => {
		if (name === undefined) {
			return all;
		}
		// `a:b:c` and `std::x::y` are no emotes; `:X::Y:` are two.
		const before = at === end ? "" : (text[at - 1] ?? "");
		const after = text[at + all.length] ?? "";
		if (before === ":" || (WORD_RE.test(before) && WORD_RE.test(after))) {
			return all;
		}
		const followed = at === end;
		end = at + all.length;
		if (drawn(name)) {
			return all;
		}
		const emoji = EMOJI[name.toLowerCase()];
		if (emoji) {
			return emoji;
		}
		const lead = !followed && TIGHT_RE.test(before) ? " " : "";
		return `${lead}*${escapeName(name)}*${TIGHT_RE.test(after) ? " " : ""}`;
	});
}

/** `text` without raw codes for emotes that `drawn` says have no picture. */
export const replaceGoneEmotes = (
	text: string,
	drawn: (name: string) => boolean
): string =>
	text
		.split(CODE_SPLIT_RE)
		.map((part, i) => (i % 2 === 1 ? part : convert(part, drawn)))
		.join("");
