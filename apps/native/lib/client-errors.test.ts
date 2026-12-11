/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { clientErrorReport, createReportGate } from "./client-errors";

describe("native client error reports", () => {
	test("carry the build version, request id and route path", () => {
		const error = Object.assign(new Error("render failed"), {
			requestId: "req-12345678",
		});
		expect(clientErrorReport(error, "1.4.0", "/market?x=1")).toMatchObject({
			app: "native",
			message: "render failed",
			requestId: "req-12345678",
			route: "/market",
			version: "1.4.0",
		});
	});

	test("the gate sends each error once and caps the total", () => {
		const gate = createReportGate(2);
		const a = new Error("a");
		expect(gate(a)).toBe(true);
		expect(gate(a)).toBe(false);
		expect(gate(new Error("b"))).toBe(true);
		expect(gate(new Error("c"))).toBe(false);
	});
});
