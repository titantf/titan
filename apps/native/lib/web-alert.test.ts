/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { webAlert } from "./web-alert";

function dialogs(answer: boolean) {
	const shown: string[] = [];
	return {
		alert: (text: string) => {
			shown.push(`alert:${text}`);
		},
		confirm: (text: string) => {
			shown.push(`confirm:${text}`);
			return answer;
		},
		shown,
	};
}

describe("webAlert", () => {
	const buttons = (log: string[]) => [
		{
			onPress: () => log.push("cancel"),
			style: "cancel" as const,
			text: "Cancel",
		},
		{ onPress: () => log.push("buy"), text: "Buy" },
	];

	test("OK runs the action (Alert.alert is a no-op on react-native-web)", () => {
		const log: string[] = [];
		const d = dialogs(true);
		webAlert(d, "Buy item", "Buy it?", buttons(log));
		expect(log).toEqual(["buy"]);
		expect(d.shown).toEqual(["confirm:Buy item\n\nBuy it?"]);
	});

	test("Cancel runs the cancel handler only", () => {
		const log: string[] = [];
		webAlert(dialogs(false), "Buy item", "Buy it?", buttons(log));
		expect(log).toEqual(["cancel"]);
	});

	test("an informational alert uses alert() and runs its button", () => {
		const log: string[] = [];
		const d = dialogs(false);
		webAlert(d, "Not enough credits", "You have 0.");
		webAlert(d, "Done", undefined, [{ onPress: () => log.push("ok") }]);
		expect(d.shown).toEqual([
			"alert:Not enough credits\n\nYou have 0.",
			"alert:Done",
		]);
		expect(log).toEqual(["ok"]);
	});
});
