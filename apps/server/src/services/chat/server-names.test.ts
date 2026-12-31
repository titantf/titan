// bun test apps/server/src/services/chat/server-names.test.ts — no database.
import { describe, expect, test } from "bun:test";

import {
	gameServerTag,
	globalLineServer,
	hostnamePlace,
	isServerAddress,
	savedServerName,
	serverLabel,
} from "./server-names";
import type { ChatServerName } from "./servers";

const de: ChatServerName = {
	alias: "",
	hostname: "titan.tf DE | MvM x1000",
	ip: "203.0.113.10:27015",
	place: "DE",
};
const hk: ChatServerName = {
	alias: "titan.tf HK | x1000",
	hostname: "titan.tf HK | x1000",
	ip: "x1000.titan.tf:27015",
	place: "HK",
};
const fresh: ChatServerName = {
	alias: "",
	hostname: "",
	ip: "198.51.100.20:27015",
	place: "US",
};

const names = new Map([de, hk, fresh].map((s) => [s.ip, s]));

describe("server names in Global (#1353)", () => {
	test("addresses are never names", () => {
		expect(isServerAddress("203.0.113.10:27015")).toBe(true);
		expect(isServerAddress("x1000.titan.tf:27015")).toBe(true);
		expect(isServerAddress("192.0.2.30")).toBe(true);
		expect(isServerAddress("x1000")).toBe(false);
		expect(isServerAddress("titan.tf HK | x1000")).toBe(false);
	});

	test("a boost level is not part of the name (#6311)", () => {
		const boosted = { ...hk, hostname: "titan.tf HK Level 3 | x1000" };
		expect(serverLabel(boosted)).toBe(serverLabel(hk));
		expect(serverLabel(undefined, boosted.hostname)).toBe("[HK] x1000");
	});

	test("place code from a hostname", () => {
		expect(hostnamePlace("titan.tf HK | x1000")).toBe("HK");
		expect(hostnamePlace("Titan.TF [SG] | Payload")).toBe("SG");
		expect(hostnamePlace("titan.tf HK 2 | MvM")).toBe("HK");
		expect(hostnamePlace("titan.tf MY Level 3 | x1000")).toBe("MY");
		expect(hostnamePlace("titan.tf MvM | x")).toBe("");
		expect(hostnamePlace("x1000")).toBe("");
	});

	test("a line stored with its address takes the server's name", () => {
		const row = { channel: de.ip, serverName: de.ip };
		expect(globalLineServer(names, row)).toBe("[DE] MvM x1000");
	});

	test("a stored name keeps its own name and gets the place", () => {
		expect(serverLabel(hk, "titan.tf HK | x1000")).toBe("[HK] x1000");
		// A website line in a server channel stored the short name.
		expect(serverLabel(hk, "x1000")).toBe("[HK] x1000");
		expect(serverLabel(undefined, "Titan.TF SG x1000")).toBe("[SG] x1000");
		// An old address the registry no longer has: the hostname's place.
		expect(serverLabel(undefined, "titan.tf DE | x1000")).toBe("[DE] x1000");
	});

	test("unknown, empty and never-heard servers still show no address", () => {
		expect(serverLabel(hk, "Unknown")).toBe("[HK] x1000");
		expect(serverLabel(fresh, fresh.ip)).toBe("[US] Server");
		expect(serverLabel(undefined, "1.2.3.4:27015")).toBe("Server");
	});

	test("a find saved with an address reads as its server's name (#2873)", () => {
		expect(savedServerName(names, de.ip)).toBe(de.hostname);
		expect(savedServerName(names, "Payload #1")).toBe("Payload #1");
		expect(savedServerName(names, fresh.ip)).toBe("");
		expect(savedServerName(names, "1.2.3.4:27015")).toBe("");
		expect(savedServerName(names, null)).toBe("");
	});

	test("game servers print the tag as place - name (#813)", () => {
		expect(gameServerTag(serverLabel(de, de.ip))).toBe("DE - MvM x1000");
		expect(gameServerTag("[HK] x1000")).toBe("HK - x1000");
		expect(gameServerTag("Server")).toBe("Server");
		expect(gameServerTag("Global")).toBe("Global");
	});

	test("website lines in Global stay Global", () => {
		expect(
			globalLineServer(names, { channel: "global", serverName: "Global" })
		).toBe("Global");
	});
});
