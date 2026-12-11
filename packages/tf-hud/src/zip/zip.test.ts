import { describe, expect, test } from "bun:test";
import { readZip, writeZip } from "./zip";

const CRC_MISMATCH = /CRC mismatch/u;

describe("zip", () => {
	test("writes the standard CRC-32 of each entry", () => {
		const data = new TextEncoder().encode("123456789");
		const zip = writeZip([{ data, path: "c.txt" }]);
		const crcField = new DataView(zip.buffer, zip.byteOffset).getUint32(
			14,
			true
		);
		expect(crcField).toBe(0xcb_f4_39_26);
	});

	test("round trips stored and deflated entries with UTF-8 names", () => {
		const repeated = new TextEncoder().encode("xpos c-50\n".repeat(200));
		const random = crypto.getRandomValues(new Uint8Array(256));
		const zip = writeZip([
			{ data: repeated, path: "hud/scripts/hudlayout.res" },
			{ data: random, path: "hud/resource/fonts/über.ttf" },
			{ data: new Uint8Array(), path: "hud/empty.txt" },
		]);
		expect(zip.length).toBeLessThan(repeated.length);
		const files = readZip(zip);
		expect([...files.keys()]).toEqual([
			"hud/scripts/hudlayout.res",
			"hud/resource/fonts/über.ttf",
			"hud/empty.txt",
		]);
		expect(files.get("hud/scripts/hudlayout.res")).toEqual(repeated);
		expect(files.get("hud/resource/fonts/über.ttf")).toEqual(random);
		expect(files.get("hud/empty.txt")?.length).toBe(0);
	});

	test("the same entries give the same bytes", () => {
		const entries = [{ data: new TextEncoder().encode("a"), path: "a.txt" }];
		expect(writeZip(entries)).toEqual(writeZip(entries));
	});

	test("finds a corrupted entry and refuses what is not a zip", () => {
		const data = new TextEncoder().encode("hello hello hello hello hello");
		const zip = writeZip([{ data, path: "a.txt" }]);
		const broken = zip.slice();
		const at = 30 + "a.txt".length + 2;
		broken[at] = 0xff - (broken[at] ?? 0);
		expect(() => readZip(broken)).toThrow();
		expect(() => readZip(new Uint8Array(10))).toThrow();
	});

	test("reports a CRC that does not match", () => {
		const zip = writeZip([{ data: new Uint8Array([1, 2, 3]), path: "b.bin" }]);
		const broken = zip.slice();
		// The stored data starts after the 30 byte local header and the name.
		broken[30 + "b.bin".length] = 9;
		expect(() => readZip(broken)).toThrow(CRC_MISMATCH);
	});
});
