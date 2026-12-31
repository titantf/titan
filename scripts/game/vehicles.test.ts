// Driveable vehicles: source pins of game/server/plugins/TF2_DrivableVehicles.sp
// and its parts. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const PLUGINS = join(import.meta.dir, "..", "..", "game", "server", "plugins");
const read = (name: string) =>
	readFileSync(join(PLUGINS, name), "utf8").replaceAll("\r\n", "\n");

const main = read("TF2_DrivableVehicles.sp");
const drive = read("TF2_DrivableVehicles/drive.sp");
const seats = read("TF2_DrivableVehicles/seats.sp");

/** Body of `header` up to the next top-level closing brace. */
function fn(source: string, header: string): string {
	const start = source.indexOf(header);
	expect(start).toBeGreaterThan(-1);
	return source.slice(start, source.indexOf("\n}\n", start));
}

describe("driveable vehicles", () => {
	test("a death, a team change and a spawn end the seat", () => {
		for (const event of ["player_death", "player_team", "player_spawn"]) {
			expect(main).toContain(`HookEvent("${event}", Event_LeaveSeat,`);
		}
		expect(fn(main, "public void Event_LeaveSeat(")).toContain(
			"TF2_SetClientLeaveSeat("
		);
	});

	test("the seat height counts in the default seat mode", () => {
		expect(fn(main, "public Action OnPlayerRunCmd(")).toContain(
			"fSeat[2] += g_fPlayerData[client][6];"
		);
	});

	test("the engine stops with its driver and when the vehicle tips over", () => {
		expect(fn(seats, "void TF2_SetClientLeaveSeat(")).toContain(
			"StopVehicleSounds(iVehicle);"
		);
		expect(fn(drive, "void DriveVehicle(")).toContain(
			"StopVehicleSounds(iVehicle);"
		);
	});

	test("Reload turns both axes of a tipped vehicle to level and stops there", () => {
		const body = fn(drive, "void DriveVehicle(");
		expect(body).toContain("fAngle[0] = TurnToLevel(fAngle[0]);");
		expect(body).toContain("fAngle[2] = TurnToLevel(fAngle[2]);");
		expect(fn(drive, "float TurnToLevel(")).toContain(
			"return fDegrees < -1.0 ? fDegrees + 1.0 : 0.0;"
		);
	});

	test("a player in a vehicle is found inside a wall too, and gets out beside it", () => {
		expect(fn(seats, "int VehicleAroundPlayer(")).toContain(
			"TRACE_ENTITIES_ONLY"
		);
		expect(fn(seats, "void LookForSeat(")).toContain("FindWayOut(client,");
	});

	test("a standing vehicle sends no stop sound with every command", () => {
		const body = fn(drive, "void DriveVehicle(");
		expect(body).toContain("if (g_fPlayerData[client][2] != 0.0)");
		expect(body).toContain("g_fPlayerData[client][2] = 0.0;");
		expect(body).toContain("if (g_fPlayerData[client][4] != 0.0)");
		expect(body).toContain("g_fPlayerData[client][4] = 0.0;");
	});
});
