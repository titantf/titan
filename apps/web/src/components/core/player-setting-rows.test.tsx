/// <reference types="bun" />

// One line per setting of the shared list: what each kind draws, and what a
// player sees when they may not change it.

import { describe, expect, test } from "bun:test";
import {
	PLAYER_SETTING_DEFAULTS,
	type PlayerSettingKey,
	type PlayerSettingsResponse,
} from "@hype/contracts/player-settings";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { isColour, opacityOf, withOpacity } from "@/lib/hex-colour";
import { type SettingValue, settingOf } from "@/lib/player-settings";

import { GameSettingRow } from "./game-setting-row";
import { SaveNote } from "./player-setting-rows";
import { withPending } from "./use-player-settings";

const html = (node: ReactNode) =>
	renderToStaticMarkup(
		<QueryClientProvider client={new QueryClient()}>{node}</QueryClientProvider>
	);

const row = (
	key: PlayerSettingKey,
	value: SettingValue = PLAYER_SETTING_DEFAULTS[key],
	locked = false
) =>
	html(
		<GameSettingRow
			locked={locked}
			onChange={() => undefined}
			setting={settingOf(key)}
			value={value}
		/>
	);

const ON = 'aria-checked="true"';
const OFF = 'aria-checked="false"';

describe("one setting", () => {
	test("a switch says what is stored", () => {
		expect(row("tips", true)).toContain(ON);
		expect(row("tips", false)).toContain(OFF);
	});

	test("a setting stored as hide or mute is on when it is false", () => {
		for (const key of ["hideEffects", "hideChat", "mute"] as const) {
			expect(row(key, false)).toContain(ON);
			expect(row(key, true)).toContain(OFF);
		}
	});

	test("a seasonal setting says so", () => {
		const badge = ">Seasonal</span>";
		expect(row("seasonalMusic")).toContain(badge);
		// Rain, leaves and fog come all year.
		expect(row("snow")).not.toContain(badge);
		expect(row("tips")).not.toContain(badge);
	});

	test("a setting with a look has its drawing, in the switch's position", () => {
		const drawing = '<span aria-hidden="true" class="pointer-events-none';
		expect(row("fov", 90)).toContain("90°");
		expect(row("hideSprays", false)).toContain(drawing);
		expect(row("hideSprays", false)).not.toContain("stroke-dasharray");
		expect(row("hideSprays", true)).toContain("stroke-dasharray");
		expect(row("volume", 40)).not.toContain(drawing);
	});

	test("a number shows its unit, a choice its option's name", () => {
		expect(row("volume", 40)).toContain("40%");
		expect(row("spectators", 2)).toContain("Count");
	});

	test("text has its box and its own Save button", () => {
		const out = row("launchOptions", "-novid");
		expect(out).toContain('value="-novid"');
		expect(out).toContain('maxLength="512"');
		expect(out).toContain(">Save</button>");
	});

	test("the MvM upgrade order is a list to press, never its stored text", () => {
		const titans = row("mvmUpgradeOrder", "");
		expect(titans).toContain("Titan&#x27;s order. Press an upgrade");
		expect(titans).toContain("Put first");
		expect(titans).toContain("Jump height, skipped");
		expect(titans).not.toContain(">Save</button>");
		// Scout: body first, then health regen as the only pick.
		const own = row("mvmUpgradeOrder", "1BWC3751");
		expect(own).toContain("Scout (your order)");
		expect(own).toContain("1. Body");
		expect(own).toContain("1. Health regen");
		expect(own.indexOf("1. Body")).toBeLessThan(own.indexOf("2. Weapons"));
	});

	test("the target HUD colour also takes an opacity, RRGGBBAA", () => {
		const out = row("targetHudColor", "FF000080");
		expect(out).toContain('value="FF000080"');
		expect(out).toContain('maxLength="9"');
		expect(out).toContain("Opacity");
		expect(out).toContain("50%");
		expect(row("trailColor", "FF0000")).not.toContain("Opacity");
		expect(isColour("FF000080", true)).toBe(true);
		expect(isColour("FF000080")).toBe(false);
		expect(isColour("FF00008", true)).toBe(false);
		expect(withOpacity("FF0000", 50)).toBe("FF000080");
		expect(withOpacity("FF000080", 100)).toBe("FF0000");
		expect(opacityOf("FF0000")).toBe(100);
	});

	test("locked: the control is off and the reason is beside the name", () => {
		const out = row("trailType", 0, true);
		expect(out).toContain("Needs Titan+");
		expect(out).toContain("disabled");
		expect(row("trailType", 0)).not.toContain("Needs Titan+");
	});
});

describe("saving", () => {
	const data: PlayerSettingsResponse = {
		lockedOptions: {},
		lockedSettings: [],
		saved: [],
		updatedAt: {},
		values: PLAYER_SETTING_DEFAULTS,
	};

	test("a change shows while it is saved and goes when it failed", () => {
		const shown = withPending(data, [{ volume: 40 }, { tips: false }]);
		expect(shown.values.volume).toBe(40);
		expect(shown.values.tips).toBe(false);
		expect(shown.values.globalChat).toBe(true);
		expect(withPending(data, [])).toBe(data);
		expect(data.values.volume).toBe(100);
	});

	test("the note is there for screen readers before anything is saved", () => {
		const out = html(<SaveNote keys={["tips"]} />);
		expect(out).toContain('role="status"');
		expect(out).not.toContain("Saved");
	});
});
