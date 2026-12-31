/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { lateSave } from "./late-save";

const DELAY_MS = 20;
const pause = () => new Promise((done) => setTimeout(done, DELAY_MS * 4));

describe("lateSave", () => {
	test("edits in quick succession save once, the last one", async () => {
		const sent: string[] = [];
		const saves = lateSave(DELAY_MS);
		saves.later(() => sent.push("first"));
		saves.later(() => sent.push("second"));
		expect(sent).toEqual([]);
		await pause();
		expect(sent).toEqual(["second"]);
	});

	test("leaving before the delay is over sends the waiting save, once", async () => {
		const sent: string[] = [];
		const saves = lateSave(DELAY_MS);
		saves.later(() => sent.push("edit"));
		saves.flush();
		expect(sent).toEqual(["edit"]);
		saves.flush();
		await pause();
		expect(sent).toEqual(["edit"]);
	});

	test("leaving with nothing to save sends nothing", async () => {
		const sent: string[] = [];
		const saves = lateSave(DELAY_MS);
		saves.flush();
		saves.later(() => sent.push("edit"));
		await pause();
		saves.flush();
		expect(sent).toEqual(["edit"]);
	});
});
