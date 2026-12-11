// Name tag text (colour codes, the game's byte limit, "after the name") and
// the eight text kinds, which must follow the game's own rules
// (./item-effects, ./item-text-rules): its 16 colours, its 20 Prefix Divider
// symbols, its word filter, {name} in the three messages and {team} only in
// the Join Team Message.
import { describe, expect, test } from "bun:test";
import type { ItemEffectSpec } from "./item-effects";
import { DIVIDER_SYMBOLS, ITEM_EFFECTS } from "./item-effects";
import {
	BLOCKED_WORDS,
	ITEM_TEXT_PALETTE,
	PLAIN_TEXT_MESSAGES,
} from "./item-text-rules";
import type { DesignerKindId } from "./workshop-designer";
import { DESIGNER_KINDS, designerKind, isTextKind } from "./workshop-designer";
import {
	decodeTagText,
	encodeTagText,
	hex6,
	parseTagItemName,
	TAG_MAX_BYTES,
	tagByteLength,
	tagItemName,
	tagPlainText,
	tagProblem,
} from "./workshop-tags";
import { textKindColor, textProblem, textProblemText } from "./workshop-text";

describe("name tag text", () => {
	test("colour codes are written where the colour changes, and read back", () => {
		const segments = [
			{ color: "ff0000", text: "Hot" },
			{ color: "00ff00", text: "Shot" },
			{ color: "ff0000", text: "!" },
		];
		const encoded = encodeTagText(segments, "ff0000");
		expect(encoded).toBe("Hot#00ff00Shot#ff0000!");
		expect(decodeTagText(encoded, "ff0000")).toEqual(segments);
		expect(tagPlainText(encoded)).toBe("HotShot!");
		// Same colour next to each other: no code. Upper case in, lower case out.
		expect(
			encodeTagText(
				[
					{ color: "FFFFFF", text: "a" },
					{ color: "ffffff", text: "b" },
				],
				"#FFFFFF"
			)
		).toBe("ab");
		expect(hex6("#FF00aa")).toBe("ff00aa");
		expect(hex6("ff00a")).toBeNull();
	});

	test("the game's limit counts bytes, colour codes included", () => {
		expect(TAG_MAX_BYTES).toBe(63);
		expect(tagProblem("x".repeat(63))).toBeNull();
		expect(tagProblem("x".repeat(64))).toBe("too-long");
		expect(tagByteLength("Hot#00ff00Shot")).toBe(14);
		expect(tagByteLength("é")).toBe(2);
		expect(tagProblem(`${"é".repeat(31)}x`)).toBeNull();
		expect(tagProblem("é".repeat(32))).toBe("too-long");
		expect(tagProblem("  ")).toBe("empty");
		expect(tagProblem("#ff0000")).toBe("empty");
		expect(tagProblem("a*b")).toBe("bad-character");
		expect(tagProblem("a#b")).toBe("bad-character");
		expect(tagProblem(`a${String.fromCharCode(7)}b`)).toBe("bad-character");
	});

	test("'after the name' is the * of the item name", () => {
		expect(tagItemName("Hot#00ff00Shot", true)).toBe("*Hot#00ff00Shot");
		expect(tagItemName("Hot", false)).toBe("Hot");
		expect(parseTagItemName("*Hot#00ff00Shot")).toEqual({
			afterName: true,
			text: "Hot#00ff00Shot",
		});
		expect(parseTagItemName("Name Tag: The Great")).toEqual({
			afterName: false,
			text: "The Great",
		});
	});
});

describe("text kinds follow the game's rules", () => {
	const problem = (id: DesignerKindId, text: string) =>
		textProblem(designerKind(id), text);
	const message = (id: DesignerKindId, text: string) => {
		const kind = designerKind(id);
		const found = textProblem(kind, text);
		return found ? textProblemText(kind, found, text) : null;
	};
	const texts = DESIGNER_KINDS.filter(isTextKind);

	test("the eight kinds are the game's types, names and limits", () => {
		expect(texts.map((k) => [k.itemType, k.label, k.text?.maxLength])).toEqual([
			["Prefix Divider", "Prefix Divider", 3],
			["Hud Title", "Hud Title", 24],
			["Join Message", "Join Message", 64],
			["Join Team Message", "Join Team Message", 64],
			["Leave Message", "Leave Message", 64],
			["Death Card", "Death Card", 80],
			["Spectator Tag", "Spectator Tag", 10],
			["Dead Tag", "*DEAD* Tag", 10],
		]);
		for (const kind of texts) {
			const spec = ITEM_EFFECTS.find((s) => s.type === kind.itemType);
			expect(kind.text).toBe(spec as ItemEffectSpec);
			expect(kind.slot).toBe(spec?.slots[0]?.slot ?? -1);
		}
	});

	test("colours: only the game's 16", () => {
		expect(ITEM_TEXT_PALETTE).toHaveLength(16);
		for (const { hex } of ITEM_TEXT_PALETTE) {
			expect(textKindColor(hex)).toBe(hex.slice(1).toLowerCase());
			expect(textKindColor(hex.slice(1).toLowerCase())).toBe(
				hex.slice(1).toLowerCase()
			);
		}
		for (const off of ["ffcc00", "#000000", "fbeccb", "", "red", null]) {
			expect([off, textKindColor(off)]).toEqual([off, null]);
		}
	});

	test("Prefix Divider: 1 to 3 of the game's 20 symbols", () => {
		expect(DIVIDER_SYMBOLS).toHaveLength(20);
		for (const symbol of DIVIDER_SYMBOLS) {
			expect([symbol, problem("prefix-divider", symbol)]).toEqual([
				symbol,
				null,
			]);
		}
		expect(problem("prefix-divider", "»»»")).toBeNull();
		expect(problem("prefix-divider", "»»»»")).toBe("too-long");
		// Symbols the old designer offered that the game does not draw.
		for (const bad of ["◆", "▸", "/", "a", "1", "[", "» "]) {
			expect([bad, problem("prefix-divider", bad)]).toEqual([bad, "symbols"]);
		}
		expect(message("prefix-divider", "a")).toBe(
			`Use only these symbols: ${DIVIDER_SYMBOLS.join(" ")}`
		);
	});

	test("{name} is required in Join, Join Team and Leave Messages", () => {
		for (const id of [
			"join-message",
			"join-team-message",
			"leave-message",
		] as const) {
			expect(problem(id, "{name} is here")).toBeNull();
			expect([id, problem(id, "someone is here")]).toEqual([
				id,
				"missing-name",
			]);
			expect(message(id, "someone is here")).toBe(
				"Put {name} where your name goes."
			);
		}
	});

	test("{team} only in a Join Team Message", () => {
		expect(problem("join-team-message", "{name} joins {team}")).toBeNull();
		for (const id of ["join-message", "leave-message"] as const) {
			expect([id, problem(id, "{name} joins {team}")]).toEqual([id, "markup"]);
			expect(message(id, "{name} joins {team}")).toBe(
				"{team} works only in a Join Team Message."
			);
		}
		// A HUD title takes no placeholder at all: {team} alone is named.
		expect(problem("hud-title", "joins {team}")).toBe("markup");
		expect(message("hud-title", "joins {team}")).toBe(
			"{team} works only in a Join Team Message."
		);
		expect(message("hud-title", "{name}")).toBe(
			"{name} works only in a Join Message or Join Team Message or Leave Message."
		);
	});

	test("the game's word filter, on every kind with words", () => {
		for (const word of BLOCKED_WORDS) {
			expect([word, problem("hud-title", word)]).toEqual([word, "blocked"]);
		}
		for (const text of [
			"Adm1n",
			"A d m i n",
			"M0D",
			// Within the 10 characters of a tag (longer is "too-long" first).
			"t.itan.tf",
			"Ѕtaff",
		]) {
			expect([text, problem("dead-tag", text)]).toEqual([text, "blocked"]);
		}
		expect(problem("join-message", "{name} the admin")).toBe("blocked");
		expect(message("hud-title", "admin")).toBe(PLAIN_TEXT_MESSAGES.blocked);
		for (const fine of ["Modest Demoman", "Rocket Man", "gg wp"]) {
			expect([fine, problem("hud-title", fine)]).toEqual([fine, null]);
		}
	});

	test("plain text: lengths, one line, no markup", () => {
		expect(problem("hud-title", "x".repeat(24))).toBeNull();
		expect(problem("hud-title", "x".repeat(25))).toBe("too-long");
		expect(message("hud-title", "x".repeat(25))).toBe(
			"Use at most 24 characters."
		);
		expect(problem("spectator-tag", "🎃".repeat(10))).toBeNull();
		expect(problem("death-card", "x".repeat(81))).toBe("too-long");
		expect(problem("hud-title", "   ")).toBe("empty");
		expect(problem("hud-title", "a\nb")).toBe("control");
		expect(problem("hud-title", "<b>hi</b>")).toBe("markup");
		expect(problem("hud-title", "two  spaces")).toBe("spacing");
	});
});
