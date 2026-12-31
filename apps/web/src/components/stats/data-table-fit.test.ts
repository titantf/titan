/// <reference types="bun" />
// Which columns a leaderboard shows at which width.
//   cd apps/web && bun test src/components/stats/data-table-fit.test.ts
import { describe, expect, test } from "bun:test";

import { drawnColumns, type FitColumn, fitColumns } from "./data-table-fit";

const RANK: FitColumn = { fit: "always", header: "#", id: "rank", width: 36 };
const PLAYER: FitColumn = { fit: "name", header: "Name", id: "name" };
const stat = (id: string, width = 60): FitColumn => ({ header: id, id, width });
const BOARD = [RANK, PLAYER, stat("score"), stat("kills"), stat("deaths")];

describe("fitColumns", () => {
	test("leaves a table without a name column alone", () => {
		expect(fitColumns([RANK, stat("score")], "score")).toBeNull();
	});

	test("columns join from left to right as they get room", () => {
		// 36 + 140 + the arrow, then 60 for each: 252, 312, 372.
		const cells = fitColumns(BOARD, "score")?.cells;
		expect(cells?.score).toBeUndefined();
		expect(cells?.rank).toBeUndefined();
		expect(cells?.kills).toBe("hidden @min-[20.5rem]:table-cell");
		expect(cells?.deaths).toBe("hidden @sm:table-cell");
	});

	test("the sorted column is always there", () => {
		const cells = fitColumns(BOARD, "deaths")?.cells;
		expect(cells?.deaths).toBeUndefined();
		expect(cells?.score).toBe("hidden @min-[20.5rem]:table-cell");
	});

	test("the menu goes once every column has room", () => {
		expect(fitColumns(BOARD, "score")?.menu).toBe("@sm:hidden");
		expect(fitColumns([RANK, PLAYER, stat("score")], "score")?.menu).toBeNull();
	});

	test("more than any screen has room for stays off, and in the menu", () => {
		const wide = [...BOARD, stat("extra", 2000)];
		const fit = fitColumns(wide, "score");
		expect(fit?.cells.extra).toBe("hidden");
		expect(fit?.menu).toBe("");
	});

	test("a column that no screen shows is not drawn until sorted by", () => {
		const wide = [...BOARD, stat("extra", 2000)];
		const drawn = (sorted: string) =>
			drawnColumns(wide, fitColumns(wide, sorted)).map(({ id }) => id);
		expect(drawn("score")).toEqual(BOARD.map(({ id }) => id));
		expect(drawn("extra")).toContain("extra");
		// Without a name column every column is there.
		expect(drawnColumns([RANK, stat("extra", 2000)], null)).toHaveLength(2);
	});

	test("the name takes the room that is left until all fit", () => {
		// 372 with the least room for a name, 472 with the usual room.
		expect(fitColumns(BOARD, "score")?.cells.name).toBe(
			"w-full min-w-0 max-w-0 overflow-x-clip @lg:w-auto @lg:max-w-56"
		);
	});
});
