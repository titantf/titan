// Reading back in a chat channel: the lines on screen stay where they are while
// older ones come in above them, also when somebody writes in the meantime.
// Browser mock (src/lib/mock-chat-lines.ts).
import { expect, test } from "@playwright/test";

import { open, watch } from "./helpers";

test("older messages keep the place, also when a new line comes in meanwhile", async ({
	page,
}) => {
	const problems = watch(page);
	await open(page, "chat", ["signed-in", "no-auto-update"]);
	await page.getByRole("button", { name: "Start chatting" }).click();
	const log = page.getByRole("log", { name: "Global messages" });
	const older = log.getByRole("button", { name: "Older messages" });
	const first = log.getByText("wave 5 done", { exact: true });
	await expect(first).toBeAttached();
	// Let the list notice that it is no longer at the bottom.
	const room = await log.evaluate(async (el) => {
		el.scrollTop = 0;
		await new Promise((done) =>
			requestAnimationFrame(() => requestAnimationFrame(done))
		);
		return el.scrollHeight - el.clientHeight;
	});
	expect(room).toBeGreaterThan(48);
	await expect(older).toBeInViewport();
	const placeOf = async () => (await first.boundingBox())?.y ?? 0;
	const before = await placeOf();

	// In one go, so the new line is there before the older ones.
	await older.evaluate((button: HTMLElement) => {
		button.click();
		const live = window as unknown as { sayInGlobal: (text: string) => void };
		live.sayInGlobal("anyone up for one more?");
	});
	await expect(log.getByText("anyone up for one more?")).toBeAttached();
	await expect(log.getByText("wave 1 done", { exact: true })).toBeAttached();
	expect(Math.abs((await placeOf()) - before)).toBeLessThan(2);
	expect(problems).toEqual([]);
});
