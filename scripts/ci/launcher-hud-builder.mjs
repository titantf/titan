// The HUD builder in the released Titan Launcher (#584), with real files: a
// HUD is in use, a new one is built from the Comp preset and installed, the
// old one is parked, a running TF2 holds the next install back, and the player
// switches back and deletes the new one. Every step is compared with tf/custom.
// Runs after launcher-shots.mjs in the open launcher, on a throwaway machine
// (.github/workflows/launcher-shots.yml).
import { execFileSync } from "node:child_process";
import { mkdir, readdir, writeFile } from "node:fs/promises";
import {
	both,
	expect,
	main,
	open,
	prove,
	reopenedIfGone,
	shoot,
	WAIT_MS,
} from "./launcher-page.mjs";

const APP = process.env.LAUNCHER;
const CUSTOM = process.env.TF_CUSTOM;
const OLD = "toonhud";
const NAME = "Night Shift";
/** The preset's button starts with its name. */
const COMP = /^Comp\b/u;
const FOLDER = "night-shift-hud";
/** The launcher looks at Steam every 5 s and lets a hidden window go after 5 more. */
const GAME_SEEN_MS = 25_000;
const STEAM = "HKCU\\Software\\Valve\\Steam";

const see = (locator) => locator.waitFor({ timeout: WAIT_MS });
const inUse = (name) => main.getByRole("region", { name: `In use: ${name}` });
const press = (name) => main.getByRole("button", { exact: true, name });
const step = (name) => main.getByRole("tab", { exact: true, name });

/** Steam's own note of the game that runs; the launcher reads nothing else. */
const steamSaysRunning = (app) =>
	execFileSync("reg", [
		"add",
		STEAM,
		"/v",
		"RunningAppID",
		"/t",
		"REG_DWORD",
		"/d",
		String(app),
		"/f",
	]);

async function build(theme) {
	await open("huds/builder", theme);
	await see(main.getByRole("img", { name: "as your HUD draws it" }));
	await main.getByRole("button", { name: COMP }).click();
	const name = main.getByRole("textbox", { exact: true, name: "Name" });
	await name.fill(NAME);
	await name.press("Enter");
}

await mkdir(`${CUSTOM}\\${OLD}\\scripts`, { recursive: true });
await writeFile(
	`${CUSTOM}\\${OLD}\\scripts\\hudlayout.res`,
	'"Resource/HudLayout.res"\n{\n}\n'
);

await prove("hud-builder", async () => {
	await both("huds", "hud-builder-before", () => inUse(OLD));

	await build("light");
	await shoot("hud-builder-start-light");
	await build("dark");
	for (const name of ["Start", "Look", "Elements", "Install"]) {
		await step(name).click();
		await shoot(`hud-builder-${name.toLowerCase()}-dark`);
	}

	await press("Install in TF2").click();
	await see(main.getByText(`${NAME} is in use. Parked: ${OLD}.`));
	await shoot("hud-builder-installed-dark");
	const folders = await readdir(CUSTOM);
	expect(
		folders.includes(FOLDER) && !folders.includes(OLD),
		`tf/custom has ${FOLDER}, and ${OLD} is set aside`
	);
	const files = await readdir(`${CUSTOM}\\${FOLDER}`, { recursive: true });
	expect(
		files.includes("info.vdf") && files.includes("scripts\\hudlayout.res"),
		`the new HUD has its ${files.length} files and folders`
	);
	console.log(files.join("\n"));
	await both("huds", "hud-builder-after", () => inUse(NAME));

	steamSaysRunning(440);
	const back = await reopenedIfGone(APP, GAME_SEEN_MS);
	console.log(
		`::notice::TF2 started: the window ${back ? "went to the tray and came back" : "was in front and stayed"}`
	);
	await build("dark");
	await step("Install").click();
	await see(main.getByText("Close TF2 to install."));
	expect(
		await press("Install in TF2").isDisabled(),
		"nothing installs while TF2 runs"
	);
	await shoot("hud-builder-tf2-running-dark");
	steamSaysRunning(0);

	await open("huds", "dark");
	await press(`${OLD}: use this`).click({ timeout: WAIT_MS });
	await see(inUse(OLD));
	const now = await readdir(CUSTOM);
	expect(
		now.includes(OLD) && !now.includes(FOLDER),
		`one press brings ${OLD} back`
	);
	await press(`Delete ${NAME}`).click();
	await main
		.getByRole("alertdialog")
		.getByRole("button", { exact: true, name: "Delete" })
		.click();
	await see(main.getByText(`Deleted ${NAME}.`));
	await shoot("hud-builder-deleted-dark");
});
