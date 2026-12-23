import { afterAll, afterEach, describe, expect, spyOn, test } from "bun:test";

import { dns, isSiteName, steamLink, steamLinks } from "./steam-link";

// Every test uses names of its own: answers are kept between calls.
const ipv4 = spyOn(dns, "ipv4");

afterEach(() => {
	ipv4.mockReset();
});

afterAll(() => {
	ipv4.mockRestore();
});

describe("steam://connect links (#1457)", () => {
	test("a titan.tf name becomes its numeric address, asked once", async () => {
		ipv4.mockResolvedValue("203.0.113.5");
		expect(await steamLink("A1.titan.tf:27016")).toBe(
			"steam://connect/203.0.113.5:27016"
		);
		expect(await steamLink("a1.titan.tf")).toBe(
			"steam://connect/203.0.113.5:27015"
		);
		expect(ipv4.mock.calls).toEqual([["a1.titan.tf"]]);
	});

	test("numbers and other names are never looked up", async () => {
		for (const target of [
			"203.0.113.9:27015",
			"example.com:27015",
			"titan.tf.example.com:27015",
		]) {
			expect(isSiteName(target)).toBe(false);
			// biome-ignore lint/performance/noAwaitInLoops: one check after another
			expect(await steamLink(target)).toBe(`steam://connect/${target}`);
		}
		expect(ipv4).not.toHaveBeenCalled();
	});

	test("without a DNS answer the link keeps the name", async () => {
		ipv4.mockRejectedValue(new Error("ENOTFOUND"));
		expect(await steamLink("b1.titan.tf:27015")).toBe(
			"steam://connect/b1.titan.tf:27015"
		);
	});

	test("several targets share one lookup per name", async () => {
		ipv4.mockResolvedValue("203.0.113.6");
		const links = await steamLinks([
			"c1.titan.tf:27015",
			"c1.titan.tf:27016",
			"203.0.113.9:27015",
			"c1.titan.tf:27015",
		]);
		expect(Object.fromEntries(links)).toEqual({
			"203.0.113.9:27015": "steam://connect/203.0.113.9:27015",
			"c1.titan.tf:27015": "steam://connect/203.0.113.6:27015",
			"c1.titan.tf:27016": "steam://connect/203.0.113.6:27016",
		});
		expect(ipv4).toHaveBeenCalledTimes(1);
	});
});
