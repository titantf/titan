/// <reference types="bun" />
// The state in front of a chat line (#1535), as titan-chat draws it.
import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { type ChatLook, Tf2ChatLine } from "./tf2-chat";

const MARKUP = /<[^>]+>/g;
const GHOST = { color: "#FFA600", text: "GHOST" };

const line = (props: {
	dead?: boolean;
	look?: ChatLook;
	team: "red" | "spec";
	teamOnly?: boolean;
}) =>
	renderToStaticMarkup(
		<Tf2ChatLine message="gg" name="Pootis" {...props} />
	).replace(MARKUP, "");

test("no tag: TF2's own words", () => {
	expect(line({ team: "spec" })).toBe("*SPEC* Pootis : gg");
	expect(line({ dead: true, team: "red" })).toBe("*DEAD* Pootis : gg");
	expect(line({ team: "red" })).toBe("Pootis : gg");
});

test("a tag sits between one pair of stars", () => {
	expect(line({ look: { specTag: GHOST }, team: "spec" })).toBe(
		"*GHOST* Pootis : gg"
	);
	const starred = { color: "#FFFFFF", text: "*BRB*" };
	expect(line({ dead: true, look: { deadTag: starred }, team: "red" })).toBe(
		"*BRB* Pootis : gg"
	);
});

test("team chat keeps the stars", () => {
	expect(line({ team: "spec", teamOnly: true })).toBe(
		"*SPEC*(TEAM) Pootis : gg"
	);
	expect(line({ look: { specTag: GHOST }, team: "spec", teamOnly: true })).toBe(
		"*GHOST*(TEAM) Pootis : gg"
	);
	expect(line({ team: "red", teamOnly: true })).toBe("(TEAM) Pootis : gg");
});
