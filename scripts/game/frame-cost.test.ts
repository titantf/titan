// Work that goes through every entity or every nav area of a map is done once for
// all who need it, not once a letter (#4292) or once a plugin (#4293), and a
// floating weapon is not teleported in every frame (#4642). Source pins.
// `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { ROOT } from "./plugin-deps";

const FULL_MOVE = /#define FULL_MOVE +16\b/;
const LOOK = /#define CHECK +8\b/;
const SCRIPTING = join(ROOT, "game/tf/addons/sourcemod/scripting");
const read = (rel: string) =>
	readFileSync(join(SCRIPTING, rel), "utf8").replaceAll("\r\n", "\n");

describe("work of one frame", () => {
	test("a text of many letters asks for the entity room once (#4292)", () => {
		const letters = read("titan-hud/overhead-letters.sp");
		const room = letters.indexOf(
			"Titan_EntityRoom(TITAN_ENTITY_RESERVE + strlen(message))"
		);
		expect(room).toBeGreaterThan(-1);
		expect(room).toBeLessThan(
			letters.indexOf("for (int i = 0; message[i] != '\\0'; i++)")
		);
		for (const source of [letters, read("titan-seasonal/christmas.sp")]) {
			expect(source).toContain("TITAN_WORLDTEXT_FACE_PLAYER, spacing, true);");
		}
		expect(read("include/titan/common/worldtext.inc")).toContain(
			"if (!roomKnown && !Titan_CanSpawnEntity())"
		);
	});

	test("one plugin lists the walkable areas of a map for all (#4293)", () => {
		const spots = read("include/titan/spots.inc");
		expect(spots).toContain("::tsList.map == GetMapName()");
		expect(spots).toContain("if (c.all > 0) ::tsList <- c");
		// The list of a map before the walk is done is made once more after it.
		expect(spots).toContain("c.walk == 0 && f != null && f.done");
		const snap = read("include/titan/spots/snap.inc");
		expect(snap).toContain("local c = TitanSpots_Cache()");
		expect(snap).not.toContain("TitanSpots_Build()");
	});

	test("a floating weapon gets a real teleport in one frame of sixteen (#4642)", () => {
		const qswf = readFileSync(
			join(ROOT, "game/server/plugins/qswf.sp"),
			"utf8"
		).replaceAll("\r\n", "\n");
		expect(qswf).toMatch(FULL_MOVE);
		expect(qswf).toMatch(LOOK);
		const frame = qswf.slice(qswf.indexOf("public void OnGameFrame()"));
		const [loop, move] = frame.split("void Move(int entity");
		expect(loop).toContain("Move(entity, tick + entity, origin, angles);");
		// The physics engine is asked in one frame of eight, not in each.
		expect(loop).toContain("if ((tick + entity) % CHECK == 0)");
		expect(loop.split("LiesStill(")).toHaveLength(2);
		expect(loop).not.toContain("TeleportEntity(");
		expect(move).toContain("if (turn % FULL_MOVE == 0)");
		// The players get the same three values as from a teleport.
		for (const [offset, prop] of [
			["g_iOrigin", "m_vecOrigin"],
			["g_iAngles", "m_angRotation"],
			["g_iFrame", "m_ubInterpolationFrame"],
		]) {
			expect(qswf).toContain(
				`${offset} = FindSendPropInfo("CBaseEntity", "${prop}");`
			);
			expect(move).toContain(`(entity, ${offset}, `);
		}
	});
});
