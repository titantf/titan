// Browser mock of the Rust install queue (content/queue.rs): one pack at a
// time, Cancel all empties what waits, and the first page asks it to update
// the outdated packs when auto-update is on, as the app does at start.
import type { QueueOutcome, QueueView } from "./install-queue";
import { LATE } from "./mock-late";
import type { Commands, Events, InstallReport, PackView } from "./types";

type Mode = Commands["install_content_pack"]["args"]["mode"];

type Emit = <E extends keyof Events>(event: E, payload: Events[E]) => void;

interface Item {
	auto: string | null;
	fresh?: boolean;
	key: string;
}

/** What Verify found while the window was gone. */
const MISSED_DAMAGE: QueueOutcome[] = [
	{
		autoName: null,
		code: null,
		key: "core",
		message: null,
		moved: [],
		ok: true,
		verified: {
			checked: 827,
			corrupted: [],
			extra: [],
			key: "core",
			missing: ["materials/titan/logo.vtf"],
			ok: false,
		},
	},
];

export function createQueueMock(deps: {
	autoUpdate: () => boolean;
	emit: Emit;
	install: (key: string, mode?: Mode) => Promise<InstallReport>;
	packs: PackView[];
	/** `missed-damage` and `late-results`: what ended while no page was there. */
	scenarios: ReadonlySet<string>;
}) {
	const waiting: Item[] = [];
	let running: string | null = null;
	let draining = false;
	let autoStarted = false;

	const view = (): QueueView => ({
		queued: waiting.map((item) => item.key),
		running,
	});
	const announce = () => deps.emit("content://queue", view());

	async function drain() {
		draining = true;
		let item = waiting.shift();
		while (item) {
			running = item.key;
			announce();
			const outcome: QueueOutcome = {
				autoName: item.auto,
				code: null,
				fresh: item.fresh,
				key: item.key,
				message: null,
				moved: [],
				ok: true,
			};
			try {
				// biome-ignore lint/performance/noAwaitInLoops: one pack at a time by design
				const done = await deps.install(
					item.key,
					item.fresh ? "fresh" : undefined
				);
				outcome.moved = done.moved;
			} catch (error) {
				const { code, message } = error as { code?: string; message: string };
				Object.assign(outcome, { code: code ?? null, message, ok: false });
			}
			running = null;
			deps.emit("content://installed", outcome);
			item = waiting.shift();
		}
		draining = false;
		announce();
	}

	function push(items: Item[]) {
		for (const item of items) {
			const there = waiting.findIndex((w) => w.key === item.key);
			if (there < 0 && running !== item.key) {
				waiting.push(item);
			} else if (there >= 0 && item.fresh) {
				waiting[there] = item;
			}
		}
		announce();
		if (!draining && waiting.length > 0) {
			drain();
		}
		return view();
	}

	const commands: Pick<
		{
			[K in keyof Commands]: (
				args: Commands[K]["args"]
			) => Commands[K]["result"];
		},
		"drop_installs" | "enqueue_installs" | "install_queue"
	> = {
		drop_installs: ({ keys }) => {
			const kept = keys ? waiting.filter((w) => !keys.includes(w.key)) : [];
			waiting.splice(0, waiting.length, ...kept);
			announce();
			return view();
		},
		enqueue_installs: ({ fresh, keys }) =>
			push(keys.map((key) => ({ auto: null, fresh, key }))),
		install_queue: () => {
			if (!autoStarted && deps.autoUpdate()) {
				autoStarted = true;
				const outdated = deps.packs.filter((p) => p.status === "outdated");
				// After the page has its answer, as the app's own start does.
				setTimeout(
					() => push(outdated.map((p) => ({ auto: p.name, key: p.key }))),
					0
				);
			}
			return {
				...view(),
				backup: null,
				late: deps.scenarios.has("late-results") ? LATE : [],
				missed: deps.scenarios.has("missed-damage") ? MISSED_DAMAGE : [],
			};
		},
	};
	return { commands };
}
