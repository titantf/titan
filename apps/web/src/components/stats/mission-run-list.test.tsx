// The marks of a run in the lists (#1983).
import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { RunMarks } from "./mission-run-list";
import { TeamMember } from "./mission-team";

const ICONS = /<img /g;
const WRAPPED_NOTE = /whitespace-normal[^>]*>Joined midway, 25 of 30 waves</;

describe("the marks of a run", () => {
	test("the record, a place and the player's own best", () => {
		const record = renderToStaticMarkup(<RunMarks personalBest rank={1} />);
		expect(record).toContain("World record");
		expect(record).toContain("Personal record");
		expect(record).not.toContain("#1");
		const fourth = renderToStaticMarkup(<RunMarks rank={4} />);
		expect(fourth).toContain("#4");
		expect(fourth).not.toContain("WR");
		expect(fourth).not.toContain("Personal record");
	});

	test("nothing for a run without a place", () => {
		expect(renderToStaticMarkup(<RunMarks />)).toBe("");
	});
});

describe("a player of a run", () => {
	const member = { player: null, steamId: "76561198000000001" };

	test("has an AFK mark with the time (#1985)", () => {
		const afk = { counts: false, of: 660, seconds: 480 };
		const html = renderToStaticMarkup(
			<TeamMember me={null} member={{ ...member, afk }} />
		);
		expect(html).toContain(">AFK<");
		expect(html).toContain("8 min of 11 min, does not count for them");
	});

	test("has none when nobody counted it", () => {
		expect(
			renderToStaticMarkup(<TeamMember me={null} member={member} />)
		).not.toContain("AFK");
	});

	test("the notes wrap in a table cell, which does not", () => {
		const html = renderToStaticMarkup(
			<TeamMember
				me={null}
				member={member}
				note="Joined midway, 25 of 30 waves"
			/>
		);
		expect(html).toMatch(WRAPPED_NOTE);
	});

	test("every class is shown, and many stand under the name", () => {
		const few = renderToStaticMarkup(
			<TeamMember
				me={null}
				member={{ ...member, classes: ["scout", "soldier", "pyro"] }}
			/>
		);
		expect(few).not.toContain("flex-col");
		const many = renderToStaticMarkup(
			<TeamMember
				me={null}
				member={{ ...member, classes: ["scout", "soldier", "pyro", "medic"] }}
				narrow
			/>
		);
		expect(many).toContain("flex-col");
		expect(many.match(ICONS)).toHaveLength(4);
	});
});
