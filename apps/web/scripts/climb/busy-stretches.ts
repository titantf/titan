// The longest busy stretches of a CPU profile, for frame-times.ts.

/** Busy stretches of the CPU profile shown, longest first. */
const STRETCHES = 6;
/** Functions shown for each stretch. */
const TOP_FUNCTIONS = 14;

interface ProfileNode {
	callFrame: {
		functionName: string;
		lineNumber: number;
		url: string;
	};
	children?: number[];
	id: number;
}

export interface CpuProfile {
	nodes: ProfileNode[];
	samples: number[];
	timeDeltas: number[];
}

const IDLE_NODES = new Set(["(idle)", "(garbage collector)", "(root)"]);

/** The CPU profile's longest stretches of samples with the main thread
 * busy, and the functions most of each went in (own time, and time with
 * them on the stack). */
export function busyStretches(profile: CpuProfile) {
	const byId = new Map(profile.nodes.map((node) => [node.id, node]));
	const parent = new Map<number, number>();
	for (const node of profile.nodes) {
		for (const child of node.children ?? []) {
			parent.set(child, node.id);
		}
	}
	const nameOf = (node: ProfileNode) => {
		const { functionName, lineNumber, url } = node.callFrame;
		const file = url.split("/").at(-1) ?? "";
		return `${functionName || "(anonymous)"} ${file}:${lineNumber + 1}`;
	};
	const stretches: { at: number; ms: number; samples: [number, number][] }[] =
		[];
	let current: (typeof stretches)[number] | null = null;
	let clock = 0;
	profile.samples.forEach((id, i) => {
		const delta = (profile.timeDeltas[i] ?? 0) / 1000;
		clock += delta;
		const node = byId.get(id);
		const idle = !node || IDLE_NODES.has(node.callFrame.functionName);
		// "(program)" between busy samples is the browser's own work in the
		// same task; a stretch only ends on idle.
		if (idle) {
			current = null;
			return;
		}
		if (!current) {
			current = { at: clock, ms: 0, samples: [] };
			stretches.push(current);
		}
		current.ms += delta;
		current.samples.push([id, delta]);
	});
	return stretches
		.sort((a, b) => b.ms - a.ms)
		.slice(0, STRETCHES)
		.map((stretch) => {
			const own = new Map<string, number>();
			const total = new Map<string, number>();
			for (const [id, ms] of stretch.samples) {
				const node = byId.get(id) as ProfileNode;
				const name = nameOf(node);
				own.set(name, (own.get(name) ?? 0) + ms);
				const seen = new Set<string>();
				for (
					let at: number | undefined = id;
					at !== undefined;
					at = parent.get(at)
				) {
					const up = byId.get(at) as ProfileNode;
					const upName = nameOf(up);
					const idle = IDLE_NODES.has(up.callFrame.functionName);
					if (!(seen.has(upName) || idle)) {
						seen.add(upName);
						total.set(upName, (total.get(upName) ?? 0) + ms);
					}
				}
			}
			const top = (map: Map<string, number>) =>
				[...map]
					.sort((a, b) => b[1] - a[1])
					.slice(0, TOP_FUNCTIONS)
					.map(([name, ms]) => `${Math.round(ms)}ms ${name}`);
			return {
				atMs: Math.round(stretch.at),
				ms: Math.round(stretch.ms),
				own: top(own),
				total: top(total),
			};
		});
}
