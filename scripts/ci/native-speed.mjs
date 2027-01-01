// Speed numbers of the phone app on an Android emulator (the Native speed
// workflow, .github/workflows/native-speed.yml, #1459), signed out, on the live
// site. Measures $SPEED_DIR/before.apk and, when it is there, after.apk, in
// turns on one emulator (before, after, after, before), so a slow machine or a
// slow minute hits both.
//
// Each turn, `SPEED_RUNS` times: a cold start on Home, on Market with nothing
// saved (a first visit) and on Market again (the saved list). Then Servers,
// Market and Forum each open cold and scroll. The app is only watched from
// outside, so it needs no measuring code: the list counts as shown when the
// lower part of the screen has rows, which the splash screen and the loading
// spinner never reach. The pictures that decided it are in the run's artifact.
//
// The emulator draws in software: slow frames compare two builds, they are not
// what a real phone shows. Processor time is the steadiest number.
//
// The emulator can hang or go offline in the middle of a turn. Then it starts
// again and that turn is measured anew, once per turn.
import { execFile } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { cpus } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";

const APP = "tf.titan.hype";
const DIR = process.env.SPEED_DIR ?? "";
const OUT = join(DIR, "out");
const RUNS = Number(process.env.SPEED_RUNS || 4);
const TOTAL_TIME = /TotalTime: (\d+)/u;
const COLD = /LaunchState: COLD/u;
const MEMORY = /TOTAL PSS:\s+(\d+)/u;
const FRAMES = /Total frames rendered: (\d+)/u;
const JANKY = /Janky frames: (\d+)/u;
const P50 = /50th percentile: (\d+)ms/u;
const P95 = /95th percentile: (\d+)ms/u;
// The command's name is in brackets and may hold spaces.
const STAT_NAME = /^.*\) /u;
const MAX_BYTES = 64 * 1024 * 1024;
const SHOW_LIMIT = 30_000;
/** A phone that just started is busy with itself. */
const SETTLE = 60_000;
/** Milliseconds per tick of /proc/<pid>/stat. */
const TICK = 10;
/** Bytes before the pixels of a raw `screencap`. */
const RAW_HEAD = 16;
const PIXEL = 4;
/** How far a colour is from the row's edge before it counts as drawn. */
const CONTRAST = 24;

if (!(DIR && Number.isInteger(RUNS) && RUNS >= 1 && RUNS <= 8)) {
	console.error("SPEED_DIR must be set and SPEED_RUNS must be 1 to 8");
	process.exit(64);
}

const execute = promisify(execFile);
async function adb(args, encoding = "utf8") {
	const { stdout } = await execute("adb", args, {
		encoding,
		maxBuffer: MAX_BYTES,
		timeout: 180_000,
	});
	return stdout;
}
const shell = (command) => adb(["shell", command]);

const saved = new Set();
/** Keeps the first picture of each name. */
async function shot(name) {
	if (saved.has(name)) {
		return;
	}
	saved.add(name);
	writeFileSync(
		join(OUT, `${name}.png`),
		await adb(["exec-out", "screencap", "-p"], "buffer")
	);
}

/** What the screen shows now, as raw pixels. */
const capture = () => adb(["exec-out", "screencap"], "buffer");

/** Per pixel row between two heights (0 to 1): is anything drawn on it? */
function drawnRows(raw, from, to) {
	const width = raw.readUInt32LE(0);
	const height = raw.readUInt32LE(4);
	const rows = [];
	// The scroll bar is on the right edge.
	const right = Math.floor(width * 0.96);
	for (let y = Math.floor(height * from); y < height * to; y += 1) {
		const line = RAW_HEAD + y * width * PIXEL;
		// The list keeps its left edge free; a line between rows has one colour.
		const edge = line + PIXEL * 2;
		let drawn = false;
		for (let x = 3; x < right && !drawn; x += 1) {
			const at = line + x * PIXEL;
			drawn =
				Math.abs(raw[at] - raw[edge]) > CONTRAST ||
				Math.abs(raw[at + 1] - raw[edge + 1]) > CONTRAST ||
				Math.abs(raw[at + 2] - raw[edge + 2]) > CONTRAST;
		}
		rows.push(drawn);
	}
	return rows;
}

/** The screen's title: the splash screen has nothing there. */
const titleShows = (raw) => drawnRows(raw, 0.045, 0.08).includes(true);

/** Rows of a list below the splash screen's logo and above the tab bar. */
function listShows(raw) {
	const rows = drawnRows(raw, 0.68, 0.86);
	return rows.filter(Boolean).length > rows.length * 0.2;
}

/** The longest empty stretch of the list, as a share of its height. */
async function emptyStretch() {
	const rows = drawnRows(await capture(), 0.15, 0.86);
	let longest = 0;
	let current = 0;
	for (const drawn of rows) {
		current = drawn ? 0 : current + 1;
		longest = Math.max(longest, current);
	}
	return (100 * longest) / rows.length;
}

/** Processor time the app used since it started, in ms. */
async function processorTime() {
	const pid = (await shell(`pidof ${APP} || true`)).trim();
	if (!pid) {
		throw new Error("the app is not running");
	}
	const fields = (await shell(`cat /proc/${pid}/stat`))
		.replace(STAT_NAME, "")
		.split(" ");
	return (Number(fields[11]) + Number(fields[12])) * TICK;
}

const numberIn = (text, pattern) => {
	const match = pattern.exec(text);
	return match ? Number(match[1]) : null;
};

/** What each build gave: metric name to its numbers. */
const results = new Map();
/** The numbers of the turn that is going on; they count when it is through. */
let ofTurn = [];
function record(build, metric, value) {
	if (value !== null && Number.isFinite(value)) {
		ofTurn.push({ build, metric, value });
	}
}
function keep({ build, metric, value }) {
	const metrics = results.get(build) ?? new Map();
	results.set(build, metrics);
	metrics.set(metric, [...(metrics.get(metric) ?? []), value]);
}

/** Opens the app cold on a path; gives the time Android measured. */
async function start(path, tries = 3) {
	await shell(`am force-stop ${APP}`);
	await sleep(1500);
	const target =
		path === "/"
			? "-a android.intent.action.MAIN -c android.intent.category.LAUNCHER"
			: `-a android.intent.action.VIEW -d hype://${path}`;
	const text = await shell(`am start -W ${target} -n ${APP}/.MainActivity`);
	if (!COLD.test(text)) {
		if (tries > 1) {
			return start(path, tries - 1);
		}
		throw new Error(`not a cold start: ${text.trim()}`);
	}
	return numberIn(text, TOTAL_TIME);
}

/** Opens Market and waits for its title (the app runs) and then its rows. */
async function openMarket(build, metric) {
	// Android's own time up to the first picture, then ours up to the rows.
	const first = await start("/market");
	const drawn = performance.now();
	let title = null;
	for (;;) {
		const raw = await capture();
		if (title === null && titleShows(raw)) {
			title = performance.now() - drawn;
		}
		if (listShows(raw)) {
			break;
		}
		if (performance.now() - drawn > SHOW_LIMIT) {
			// One bad moment of the network should not cost the whole run.
			console.error(`${build}: no market rows in ${SHOW_LIMIT / 1000} s`);
			process.exitCode = 1;
			await shot(`${build}-${metric}-missing`);
			return;
		}
	}
	const wait = performance.now() - drawn;
	await shot(`${build}-${metric}`);
	if (first !== null) {
		record(build, `${metric}: title`, title === null ? null : first + title);
		record(build, metric, first + wait);
	}
}

async function starts(build) {
	for (let run = 0; run < RUNS; run += 1) {
		record(build, "cold start", await start("/"));
		await sleep(5000);
		record(build, "processor, first 5 s", await processorTime());
		await shot(`${build}-home`);
		await shell(`pm clear ${APP}`);
		await openMarket(build, "market list, first visit");
		// The app saves the list at most once a second.
		await sleep(4000);
		await openMarket(build, "market list, saved");
	}
}

const swipe = (from, to) => shell(`input swipe 360 ${from} 360 ${to} 120`);

async function scroll(build, screen) {
	await start(`/${screen}`);
	await sleep(6000);
	await shot(`${build}-${screen}`);
	const before = await processorTime();
	await shell(`dumpsys gfxinfo ${APP} reset`);
	for (let count = 0; count < 12; count += 1) {
		await swipe(1200, 400);
		await sleep(400);
	}
	for (let count = 0; count < 6; count += 1) {
		await swipe(400, 1200);
		await sleep(400);
	}
	await sleep(1500);
	const frames = await shell(`dumpsys gfxinfo ${APP}`);
	const total = numberIn(frames, FRAMES);
	const janky = numberIn(frames, JANKY);
	record(build, `${screen}: frames drawn`, total);
	record(
		build,
		`${screen}: slow frames`,
		total && janky !== null ? (100 * janky) / total : null
	);
	record(build, `${screen}: middle frame`, numberIn(frames, P50));
	record(build, `${screen}: 95% of frames under`, numberIn(frames, P95));
	record(
		build,
		`${screen}: processor while scrolling`,
		(await processorTime()) - before
	);
	record(
		build,
		`${screen}: memory`,
		(numberIn(await shell(`dumpsys meminfo ${APP}`), MEMORY) ?? Number.NaN) /
			1024
	);
}

/** Rows that come too late leave holes; frame counts do not show those. */
async function holes(build) {
	for (let count = 0; count < 12; count += 1) {
		await swipe(1200, 300);
		record(build, "market: longest hole while scrolling", await emptyStretch());
	}
}

async function turn(build) {
	// Android refuses an older version over a newer one, so the other build goes.
	await shell(`pm uninstall ${APP} || true`);
	await adb(["install", join(DIR, `${build}.apk`)]);
	// Full machine code for both, so Android's own warm-up is not measured.
	await shell(`cmd package compile -m speed -f ${APP}`);
	await shell(`pm clear ${APP}`);
	// The first start after an install does one-time work.
	await start("/");
	await sleep(8000);
	await starts(build);
	for (const screen of ["servers", "forum", "market"]) {
		await scroll(build, screen);
	}
	await holes(build);
}

/** One turn, and once more on a phone that started again when it fails. */
async function steadyTurn(build) {
	try {
		await turn(build);
	} catch (error) {
		console.error("The turn failed, so it runs again:", error);
		ofTurn = [];
		await execute("bash", [join(DIR, "native-speed.sh"), "restart"], {
			timeout: 11 * 60_000,
		});
		await sleep(SETTLE);
		await turn(build);
	}
	ofTurn.splice(0).forEach(keep);
}

const UNITS = [
	["slow frames", "%"],
	["hole", "%"],
	["memory", "MB"],
	["frames drawn", ""],
	["", "ms"],
];
const unitOf = (metric) => UNITS.find(([part]) => metric.includes(part))[1];

const middle = (values) => {
	const sorted = [...values].sort((a, b) => a - b);
	const half = Math.floor(sorted.length / 2);
	return sorted.length % 2
		? sorted[half]
		: (sorted[half - 1] + sorted[half]) / 2;
};
const round = (value) => (value < 20 ? value.toFixed(1) : value.toFixed(0));
const cell = (values, unit) =>
	values
		? `${round(middle(values))} ${unit} (${round(Math.min(...values))}–${round(Math.max(...values))})`
		: "–";

function table(names) {
	const metrics = [
		...new Set(
			names.flatMap((build) => [...(results.get(build)?.keys() ?? [])])
		),
	];
	const lines = metrics.map((metric) => {
		const unit = unitOf(metric);
		const values = names.map((build) => results.get(build)?.get(metric));
		const cells = values.map((list) => cell(list, unit));
		if (values.length === 2) {
			const [old, now] = values.map((list) => (list ? middle(list) : 0));
			cells.push(old ? `${(((now - old) / old) * 100).toFixed(0)}%` : "–");
		}
		return `| ${metric} | ${cells.join(" | ")} |`;
	});
	const heads = ["", ...names, ...(names.length === 2 ? ["change"] : [])];
	return [
		`| ${heads.join(" | ")} |`,
		`|${heads.map(() => "---").join("|")}|`,
		...lines,
	].join("\n");
}

function report(names) {
	const text = [
		"## Phone app on an Android emulator",
		"",
		table(names),
		"",
		`Middle value (lowest–highest). ${RUNS} starts of each kind per turn, two turns per build, signed out on live titan.tf. Drawn in software on ${cpus()[0]?.model ?? "an unknown processor"}: compare the columns, not with a real phone. Lists are timed to about 0.2 s.`,
		"",
	].join("\n");
	console.log(text);
	if (process.env.GITHUB_STEP_SUMMARY) {
		appendFileSync(process.env.GITHUB_STEP_SUMMARY, text);
	}
	const raw = Object.fromEntries(
		[...results].map(([build, metrics]) => [build, Object.fromEntries(metrics)])
	);
	writeFileSync(join(OUT, "numbers.json"), JSON.stringify(raw, null, "\t"));
}

mkdirSync(OUT, { recursive: true });
const builds = ["before", "after"].filter((build) =>
	existsSync(join(DIR, `${build}.apk`))
);
try {
	await sleep(SETTLE);
	for (const build of [...builds, ...builds.toReversed()]) {
		console.log(`Turn: ${build}`);
		await steadyTurn(build);
	}
} catch (error) {
	await shot("failed").catch(() => undefined);
	writeFileSync(
		join(OUT, "logcat.txt"),
		await shell("logcat -d -t 3000").catch(String)
	);
	console.error(error);
	process.exitCode = 1;
} finally {
	// Of a turn that broke off twice, what it had is better than nothing.
	ofTurn.splice(0).forEach(keep);
	report(builds);
}
