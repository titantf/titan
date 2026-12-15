import { describe, expect, test } from "bun:test";

import { server } from "./server-fixtures";
import { regionName, regionPlace, serverName } from "./utils";

describe("server names and regions", () => {
	test("a server that went down keeps the name it had while up", () => {
		const alias = "titan.tf HK | x1000";
		expect(serverName(server(1, { alias, name: "x1000" }))).toBe("x1000");
		expect(serverName(server(1, { alias, offline: true }))).toBe("x1000");
		expect(serverName(server(1, { offline: true }))).toBe("sg1.example:27015");
	});

	test("regions read as places", () => {
		expect(regionName("HK")).toBe("Hong Kong");
		expect(regionName("SEA")).toBe("Southeast Asia");
		expect(regionName("")).toBe("-");
		expect(regionPlace("uk")).toBe("the United Kingdom");
		expect(regionPlace("")).toBeNull();
		expect(regionPlace("dev")).toBeNull();
	});
});
