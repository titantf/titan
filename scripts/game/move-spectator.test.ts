// titan-admin !move (commands.sp, #4330): source pins. In MvM sigsegv kicks
// spectators above sig_mvm_spectator_max_players, so the command moves only as
// many as fit and tells the staff member the rest. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const source = readFileSync(
	join(
		import.meta.dir,
		"..",
		"..",
		"game/tf/addons/sourcemod/scripting/titan-admin/commands.sp"
	),
	"utf8"
).replaceAll("\r\n", "\n");

/** Body of `name` (from its header to the next top-level closing brace). */
function fn(header: string): string {
	const start = source.indexOf(header);
	expect(start).toBeGreaterThan(-1);
	return source.slice(start, source.indexOf("\n}\n", start));
}

describe("!move to spectator", () => {
	const move = fn("public Action Admin_ChangeTeam(");
	const room = fn("static int AdminCommands_SpectatorRoom(");

	test("only a move to spectator has a limit", () => {
		expect(move).toContain(
			"int room = team == 1 ? AdminCommands_SpectatorRoom() : -1;"
		);
	});

	test("a player without room is skipped before the move", () => {
		const skip = move.indexOf("left++;\n\t\t\t\tcontinue;");
		expect(skip).toBeGreaterThan(-1);
		expect(skip).toBeLessThan(move.indexOf("ChangeClientTeam("));
	});

	test("the staff member is told how many were not moved", () => {
		expect(move).toContain("if (left > 0)");
		expect(move).toContain("Not moved: %d.");
	});

	test("no limit outside MvM, without sigsegv or with -1", () => {
		expect(room).toContain('FindConVar("sig_mvm_spectator_max_players")');
		expect(room).toContain(
			"if (limit == null || limit.IntValue < 0 || !Titan_IsMvM())"
		);
	});

	test("people who already watch take up room, robots do not", () => {
		expect(room).toContain(
			"IsClientInGame(i) && !IsFakeClient(i) && GetClientTeam(i) <= 1"
		);
	});
});
