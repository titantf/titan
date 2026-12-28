// The guild card shows the guild's own emblem on the guild's colour (#4239),
// drawn from the artwork the website uses. The letter is only the fallback.
import { describe, expect, test } from "bun:test";
import { emblemTileSvg } from "../../../packages/contracts/src/guild-emblem-art";
import {
	GUILD_COLORS,
	GUILD_EMBLEMS,
} from "../../../packages/contracts/src/guilds-limits";
import type { Backend } from "../src/backend";
import type { CardNode } from "../src/cards/h";
import { type PanelSpec, panelCard } from "../src/cards/panel";
import { createCardRenderer } from "../src/cards/render";
import { svgDataUri } from "../src/cards/theme";
import { commandContext } from "../src/context";
import { guildCommand } from "../src/game/guild";
import { interactionSchema } from "../src/interaction";
import { fakeGameBackend, NOW } from "./game-fixtures";
import { guild } from "./world-fixtures";

const asked = interactionSchema.parse({
	data: { name: "guild", options: [{ name: "tag", type: 3, value: "FIX" }] },
	id: "200000000000000001",
	type: 2,
	user: { id: "100000000000000001" },
});

/** The card /guild makes for a guild with this emblem picture. */
async function cardOf(emblemSvg: string | null | undefined) {
	const sample = guild();
	if (sample.status !== "ok") {
		throw new Error("the fixture has no guild");
	}
	const ctx = commandContext({
		backend: {
			...fakeGameBackend([]),
			guild: () =>
				Promise.resolve({
					...sample,
					guild: { ...sample.guild, emblemSvg },
				}),
		} as unknown as Backend,
		color: 0,
		now: () => NOW,
		siteName: "Titan",
		siteUrl: "https://titan.tf",
	});
	const { card } = await guildCommand(ctx)(asked);
	return card as PanelSpec;
}

/** Every picture and every text on a card. */
function drawn(node: CardNode): string[] {
	return [
		...(node.props.src ? [node.props.src] : []),
		...(node.props.children ?? []).flatMap((c) =>
			c && typeof c === "object" ? drawn(c) : [String(c)]
		),
	];
}

const onCard = (spec: PanelSpec) =>
	drawn(panelCard(spec, { flag: () => null, image: () => null }));

describe("/guild shows the guild's emblem", () => {
	const renderer = createCardRenderer();

	test("every emblem is on the card, each its own picture", async () => {
		const pictures = await Promise.all(
			GUILD_EMBLEMS.map(async (emblem, n) => {
				const svg = emblemTileSvg(emblem, GUILD_COLORS[n] ?? "#3b82f6");
				const spec = await cardOf(svg);
				expect(onCard(spec)).toContain(svgDataUri(svg ?? ""));
				expect(onCard(spec)).not.toContain("F");
				return Buffer.from((await renderer.render(spec)).png).toString(
					"base64"
				);
			})
		);
		expect(new Set(pictures).size).toBe(GUILD_EMBLEMS.length);
	}, 30_000);

	test("the letter when the emblem is not known, or the server is older", async () => {
		expect(onCard(await cardOf(null))).toContain("F");
		expect(onCard(await cardOf(undefined))).toContain("F");
	});
});
