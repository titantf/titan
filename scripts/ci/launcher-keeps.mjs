// What the released Titan Launcher keeps: the place in a chat while older lines
// load and somebody writes in the meantime (#5893), and the saved theme when a
// new one can't be saved (#5894). The runner has no account, so the chat is a
// test player's (launcher-player.mjs) and its lines come when this script says
// so; the theme really fails, with a folder where the settings file is written.
// Runs in the open launcher, on a throwaway machine
// (.github/workflows/launcher-shots.yml).
import { existsSync, mkdirSync, readFileSync, rmdirSync } from "node:fs";
import { join } from "node:path";

import {
	expect,
	invoke,
	main,
	open,
	prove,
	shoot,
	sleep,
	WAIT_MS,
} from "./launcher-page.mjs";
import { answerInWindow, answersOf, LOOK_NAMES } from "./launcher-player.mjs";

const SETTINGS = join(process.env.APPDATA, "tf.titan.desktop", "settings.json");
/** The launcher writes the settings here first, then renames the file. */
const HALF_WRITTEN = `${SETTINGS}.tmp`;
const MINUTE_MS = 60_000;
const SHOWN = 40;
const OLDER = 20;
/** The line whose place is measured: the first one before the older ones come. */
const FIRST = `Line ${OLDER + 1}`;
const NEW_LINE = "Anyone up for one more?";

const answers = answersOf(LOOK_NAMES[0]);
const { chat_open: channel } = answers.commands;
const lineAt = (index, message = `Line ${index}`) => {
	const ago = (OLDER + SHOWN + 1 - index) * MINUTE_MS;
	return {
		...channel.items[index % 2],
		createdAt: new Date(Date.now() - ago).toISOString(),
		id: `6ade8b36${String(index).padStart(16, "0")}`,
		message,
	};
};
const lines = Array.from({ length: OLDER + SHOWN }, (_, at) => lineAt(at + 1));
const older = lines.slice(0, OLDER);
const shown = lines.slice(OLDER);

/**
 * Runs in the window before its own scripts: the older lines wait for
 * `keeps.older()`, and `keeps.say()` sends a new one down the live connection.
 */
function answerChat({ first, fresh }) {
	const next = window.fetch.bind(window);
	const reply = (body) =>
		new Response(JSON.stringify(body), {
			headers: { "content-type": "application/json", "Tauri-Response": "ok" },
		});
	const live = {};
	const send = (frame) => {
		window.__TAURI_INTERNALS__.runCallback(live.id, {
			index: live.sent,
			message: frame,
		});
		live.sent += 1;
	};
	const event = (name, data) =>
		send({
			kind: "text",
			text: `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`,
		});
	const waiting = [];
	window.keeps = {
		asked: () => waiting.length,
		older: () => {
			for (const answer of waiting.splice(0)) {
				answer(reply(first));
			}
		},
		say: () => event("message", { emotes: {}, item: fresh }),
	};
	window.fetch = (input, init) => {
		const url = new URL(input?.url ?? input, location.href);
		const command =
			url.hostname === "ipc.localhost" ? url.pathname.slice(1) : "";
		if (command === "chat_messages" && JSON.parse(init.body).before) {
			return new Promise((done) => waiting.push(done));
		}
		if (command === "chat_stream") {
			const { onFrame, target } = JSON.parse(init.body);
			if (!target.list) {
				live.id = Number(onFrame.split(":")[1]);
				live.sent = 0;
				setTimeout(() => {
					send({ kind: "open" });
					event("ready", { resumed: true });
				}, 0);
			}
			return new Promise(() => undefined);
		}
		return next(input, init);
	};
}

/** Older lines come in above, also after a new one below (#5893). */
async function place() {
	const cursor = { ...channel.cursor, after: shown.at(-1).id };
	const { chat_messages: page } = answers.commands;
	answers.commands.chat_open = {
		...channel,
		cursor: { ...cursor, before: shown[0].id },
		hasMore: true,
		items: shown,
	};
	await main.addInitScript(answerInWindow, answers);
	await main.addInitScript(answerChat, {
		first: { ...page, cursor: { ...cursor, before: null }, items: older },
		fresh: lineAt(lines.length + 1, NEW_LINE),
	});
	await open("chat", "dark");
	const log = main.getByRole("log", { name: "Global messages" });
	const start = main.getByRole("button", { name: "Start chatting" });
	await start.or(log).first().waitFor({ timeout: WAIT_MS });
	if (await start.isVisible()) {
		await start.click();
	}
	const line = log.getByText(FIRST, { exact: true });
	await line.waitFor({ timeout: WAIT_MS });
	await sleep(3000);
	await log.evaluate((element) => {
		element.scrollTop = 0;
	});
	await sleep(1000);
	const top = async () => Math.round((await line.boundingBox()).y);
	const before = await top();
	await shoot("keeps-5893-1-before");
	await log.getByRole("button", { name: "Older messages" }).click();
	await main.waitForFunction(() => window.keeps.asked() === 1);
	await main.evaluate(() => window.keeps.say());
	await log.getByText(NEW_LINE).waitFor({ timeout: WAIT_MS });
	await sleep(1000);
	const between = await top();
	expect(
		Math.abs(between - before) < 2,
		`#5893: a new line came in first, "${FIRST}" moved ${between - before} px`
	);
	await main.evaluate(() => window.keeps.older());
	await log.getByText("Line 1", { exact: true }).waitFor({ timeout: WAIT_MS });
	await sleep(1000);
	const after = await top();
	await shoot("keeps-5893-2-after");
	expect(
		Math.abs(after - before) < 2,
		`#5893: ${OLDER} older lines came in, "${FIRST}" moved ${after - before} px`
	);
}

/** A theme that can't be saved goes back, and the same pick works again (#5894). */
async function theme() {
	const saved = () => JSON.parse(readFileSync(SETTINGS, "utf8")).appearance;
	const onScreen = () =>
		main.evaluate(() => document.documentElement.classList.contains("dark"));
	await open("settings", "light");
	const dark = main.getByRole("button", { exact: true, name: "Dark" });
	await dark.waitFor({ timeout: WAIT_MS });
	expect(existsSync(SETTINGS) && saved() === "light", "#5894: light is saved");
	mkdirSync(HALF_WRITTEN);
	try {
		await dark.click();
		await main
			.locator("[data-sonner-toast]")
			.first()
			.waitFor({ timeout: WAIT_MS });
		await sleep(2000);
		await shoot("keeps-5894-1-not-saved");
		expect(
			!(await onScreen()) &&
				(await dark.getAttribute("aria-pressed")) === "false" &&
				saved() === "light",
			"#5894: Dark could not be saved, a message says so and light is back"
		);
	} finally {
		rmdirSync(HALF_WRITTEN);
	}
	await dark.click();
	await sleep(3000);
	const { appearance } = await invoke("get_settings");
	await shoot("keeps-5894-2-saved");
	expect(
		(await onScreen()) && appearance === "dark" && saved() === "dark",
		"#5894: the same pick again shows Dark and saves it"
	);
}

await prove("keeps", async () => {
	await theme();
	await place();
});
