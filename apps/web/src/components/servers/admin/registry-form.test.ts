import { describe, expect, test } from "bun:test";

import { bodyOf, editOf, formOf } from "./registry-form";
import type { RegistryServer } from "./registry-list";

const VERSION = "2026-12-30T10:00:00.000Z";

const server: RegistryServer = {
	address: "10.0.0.5:27015",
	alias: "sg1",
	countryId: "SG",
	enabled: true,
	featured: false,
	flagId: "sg",
	hasToken: true,
	host: "OVH",
	id: "64b000000000000000000001",
	label: "1",
	locked: false,
	nodeId: "",
	pingUrl: "",
	place: {
		address: "10.0.0.5:27015",
		countryId: "SG",
		flagId: "sg",
		name: "Singapore 1",
		region: "SEA",
	},
	playerAlertAbove: null,
	region: "SEA",
	sponsor: null,
	tags: ["new", "mvm"],
	updatedAt: VERSION,
};

describe("editing a server of the registry", () => {
	test("sends only the changed fields and the version the form started from", () => {
		const form = { ...formOf(server), host: "Azure", tags: "new,mvm , afk" };
		expect(editOf(server, form)).toEqual({
			host: "Azure",
			tags: ["new", "mvm", "afk"],
			version: VERSION,
		});
	});

	test("a form that was not changed sends nothing", () => {
		expect(editOf(server, formOf(server))).toBeNull();
		// Another way to write the same tags is no change.
		expect(editOf(server, { ...formOf(server), tags: "new,mvm" })).toBeNull();
	});

	test("an emptied field is a change", () => {
		const alert = { ...server, playerAlertAbove: 20 };
		expect(
			editOf(alert, { ...formOf(alert), alias: "", playerAlertAbove: "" })
		).toEqual({ alias: "", playerAlertAbove: null, version: VERSION });
	});

	test("a server without a version is saved without one", () => {
		const old = { ...server, updatedAt: null };
		expect(editOf(old, { ...formOf(old), enabled: false })).toEqual({
			enabled: false,
		});
	});

	test("a new server sends every field", () => {
		expect(bodyOf(formOf(server))).toEqual({
			address: "10.0.0.5:27015",
			alias: "sg1",
			countryId: "SG",
			enabled: true,
			featured: false,
			flagId: "sg",
			host: "OVH",
			locked: false,
			nodeId: "",
			pingUrl: "",
			playerAlertAbove: null,
			region: "SEA",
			tags: ["new", "mvm"],
		});
	});
});
