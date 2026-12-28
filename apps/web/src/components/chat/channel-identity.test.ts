import { describe, expect, test } from "bun:test";
import { channelMark, channelState, mapMode } from "@hype/contracts/chat-view";
import {
	channelName,
	channelRegion,
	channelStub,
	channelSubline,
	chatHref,
	countryCode,
	slotsLabel,
	slotsText,
} from "@/components/chat/channel-identity";
import { channel } from "@/components/chat/chat-test-fixtures";

describe("state dot", () => {
	test("players, filling, empty and unavailable", () => {
		expect(channelState(channel({ players: 3 }))).toBe("playing");
		expect(channelState(channel({ connecting: 1 }))).toBe("filling");
		expect(channelState(channel())).toBe("empty");
		expect(channelState(channel({ joinable: false, players: 3 }))).toBe(
			"unavailable"
		);
	});

	test("the count says the same in words", () => {
		const c = channel({ connecting: 2, players: 12 });
		expect(slotsText(c)).toBe("12 (+2)/24");
		expect(slotsLabel(c)).toBe("12 of 24 playing, 2 connecting");
		expect(slotsText(channel({ players: 5 }))).toBe("5/24");
		expect(slotsLabel(channel({ players: 5 }))).toBe("5 of 24 playing");
	});
});

describe("avatar mark", () => {
	test("Global is the globe", () => {
		expect(channelMark(channelStub("global"))).toEqual({ kind: "global" });
	});

	test("a server with a country shows its flag; the flag id wins", () => {
		expect(channelMark(channel({ countryId: "sg" }))).toEqual({
			code: "SG",
			kind: "flag",
		});
		expect(channelMark(channel({ countryId: "US", flagId: "uk" }))).toEqual({
			code: "UK",
			kind: "flag",
		});
	});

	test("no country: the map's mode initial on a stable team colour", () => {
		const a = channelMark(channel({ countryId: "", map: "koth_viaduct" }));
		expect(a).toMatchObject({ kind: "mode", letter: "K" });
		expect(
			channelMark(channel({ countryId: "", map: "koth_viaduct" }))
		).toEqual(a);
		const team = a.kind === "mode" ? a.team : null;
		expect(team === "red" || team === "blue").toBe(true);
	});

	test("neither country nor a mode map: the plain server mark", () => {
		expect(channelMark(channel({ countryId: "", map: "" }))).toEqual({
			kind: "server",
		});
		expect(channelMark(channel({ countryId: "XYZ", map: "itemtest" }))).toEqual(
			{ kind: "server" }
		);
	});

	test("helpers", () => {
		expect(countryCode(channel({ countryId: " de " }))).toBe("DE");
		expect(countryCode(channel({ countryId: "" }))).toBeNull();
		expect(mapMode("pl_upward")).toBe("pl");
		expect(mapMode("CP_Process_Final")).toBe("cp");
		expect(mapMode("itemtest")).toBeNull();
	});
});

describe("region", () => {
	test("is the place the server browser names", () => {
		expect(channelRegion(channel({ countryId: "hk" }))).toBe("Hong Kong");
		expect(channelRegion(channel({ countryId: "US" }))).toBe("Virginia");
	});

	test("an unknown place keeps its code, none is none", () => {
		expect(channelRegion(channel({ countryId: "XX" }))).toBe("XX");
		expect(channelRegion(channel({ countryId: "" }))).toBeNull();
		expect(channelRegion(channelStub("global"))).toBeNull();
	});
});

describe("names and links", () => {
	test("offline servers have no name, so the row says Unavailable", () => {
		expect(channelName(channel({ joinable: false, name: "" }))).toBe(
			"Unavailable"
		);
		expect(channelName(channel())).toBe("Titan Payload");
	});

	test("the line under the name", () => {
		expect(channelSubline(channelStub("global"))).toBe("Every server");
		expect(channelSubline(channel())).toBe("Upward");
		expect(channelSubline(channel({ map: "" }))).toBe("Map unknown");
	});

	test("a stub before the list has the channel", () => {
		expect(channelStub("global")).toMatchObject({
			kind: "global",
			name: "Global",
		});
		expect(
			channelStub("1.2.3.4:27015", { map: "cp_dustbowl", name: "Titan #2" })
		).toMatchObject({ kind: "server", map: "cp_dustbowl", name: "Titan #2" });
	});

	test("chat page links carry the channel", () => {
		expect(chatHref(null)).toBe("/chat");
		expect(chatHref("global")).toBe("/chat?channel=global");
		expect(chatHref("1.2.3.4:27015")).toBe("/chat?channel=1.2.3.4%3A27015");
	});
});
