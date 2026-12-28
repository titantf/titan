// Two people with the same site alert open: the second save is refused and
// says what the alert is now (#4264).
import { beforeEach, describe, expect, test } from "bun:test";
import { SiteAlertModel } from "@hype/db";

import { makeUser, setupAdminDatabase } from "./admin.fixtures";
import {
	clearAlertsCache,
	getAlerts,
	type SiteAlertInput,
	updateAlert,
} from "./alerts";

setupAdminDatabase();

const text = (title: string): SiteAlertInput => ({
	background: "",
	color: "info",
	icon: "",
	message: `${title} message`,
	title,
	videoLink: "",
	videoType: "none",
});

describe("saving a site alert that changed (#4264)", () => {
	beforeEach(async () => {
		await SiteAlertModel.deleteMany({});
		clearAlertsCache();
	});

	test("the version the form was opened with must still be the saved one", async () => {
		const admin = await makeUser("admin");
		const opened = await updateAlert("global", text("First"), admin.id);
		const second = await updateAlert(
			"global",
			text("Second"),
			admin.id,
			opened.version
		);
		expect(second.version > opened.version).toBe(true);

		await expect(
			updateAlert("global", text("Third"), admin.id, opened.version)
		).rejects.toMatchObject({
			code: "ALERT_CHANGED",
			details: { alert: { title: "Second", version: second.version } },
			status: 409,
		});
		expect((await getAlerts()).global.title).toBe("Second");

		// With the new state loaded it saves.
		const third = await updateAlert(
			"global",
			text("Third"),
			admin.id,
			second.version
		);
		expect(third.title).toBe("Third");
	});

	test("two first saves at once: one counts", async () => {
		const admin = await makeUser("admin");
		const { version } = (await getAlerts()).home;
		const both = await Promise.allSettled([
			updateAlert("home", text("One"), admin.id, version),
			updateAlert("home", text("Two"), admin.id, version),
		]);
		expect(both.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
		expect(both.find((r) => r.status === "rejected")).toMatchObject({
			reason: { code: "ALERT_CHANGED" },
		});
		expect(await SiteAlertModel.countDocuments({ key: "home" })).toBe(1);
	});

	test("a page of before this check sends no version and saves", async () => {
		const admin = await makeUser("admin");
		await updateAlert("global", text("First"), admin.id);
		const saved = await updateAlert("global", text("Second"), admin.id);
		expect(saved.title).toBe("Second");
	});
});
