// The run timer's settings on the site (#1653, #4164), as the seeded `user`:
// every one is on from the start, a switched off group hides its own rows, and
// what is changed here is there after a reload. Attaches a 1440 and a 390
// shot of both cards with E2E_PROOF_SHOTS=1. Puts the defaults back.
import { expect, type Page, type TestInfo, test } from "@playwright/test";

import { quietNetwork } from "../quiet-network";
import { openSession } from "./helpers";

const SETTINGS = "/api/core/player-settings";
const DEFAULTS = {
	mvmTimer: true,
	mvmTimerClock: 0,
	mvmTimes: true,
	mvmTimesPr: true,
	mvmTimesStars: true,
	mvmTimesWr: true,
};
const PARTS = ["Run Times: PR", "Run Times: WR", "Run Times: Stars"];
const SIZES = [
	{ height: 900, width: 1440 },
	{ height: 844, width: 390 },
];
const SHOTS = process.env.E2E_PROOF_SHOTS === "1";

const toggle = (page: Page, name: string) =>
	page.getByRole("switch", { exact: true, name });

async function openSettings(page: Page) {
	await page.goto("/settings/game");
	await expect(toggle(page, "Run Timer")).toBeVisible();
	await quietNetwork(page, 5000);
}

async function shoot(page: Page, info: TestInfo, width: number) {
	for (const [card, name] of [
		["center", "Run Timer"],
		["right", "Run Times: PR"],
	] as const) {
		// In the middle of the screen: the phone's bottom bar covers the edge.
		await toggle(page, name).evaluate((row) =>
			row.scrollIntoView({ block: "center" })
		);
		await info.attach(`1653-${card}-${width}.png`, {
			body: await page.screenshot(),
			contentType: "image/png",
		});
	}
}

test("Run timer settings: on by default, a group hides its rows, kept after a reload", async ({
	browser,
}, info) => {
	test.setTimeout(120_000);
	const { api, context, page } = await openSession(browser, "user");
	const reset = await api.send("PATCH", SETTINGS, DEFAULTS);
	expect(reset.status).toBe(200);
	try {
		for (const size of SIZES) {
			await page.setViewportSize(size);
			await openSettings(page);
			for (const name of ["Run Timer", "Run Times", ...PARTS]) {
				await expect(toggle(page, name)).toBeChecked();
			}
			await expect(
				page.getByLabel("Run Timer Shows", { exact: true })
			).toBeVisible();
			if (SHOTS) {
				await shoot(page, info, size.width);
			}
		}

		await toggle(page, "Run Timer").click();
		await toggle(page, "Run Times: WR").click();
		await expect
			.poll(async () => (await api.get(SETTINGS)).body)
			.toMatchObject({ values: { mvmTimer: false, mvmTimesWr: false } });
		await openSettings(page);
		await expect(toggle(page, "Run Timer")).not.toBeChecked();
		await expect(toggle(page, "Run Times: WR")).not.toBeChecked();
		await expect(
			page.getByLabel("Run Timer Shows", { exact: true })
		).toHaveCount(0);

		await toggle(page, "Run Times").click();
		for (const name of PARTS) {
			await expect(toggle(page, name)).toHaveCount(0);
		}
	} finally {
		await api.send("PATCH", SETTINGS, DEFAULTS);
		await context.close();
	}
});
