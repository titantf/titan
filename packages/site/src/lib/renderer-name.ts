// What draws 3D on this device, for low performance mode's "Auto"
// (watch-speed.ts). The answer comes from the browser's graphics process, and
// the one who asks stands still until it has time: on a weak PC with a page
// full of pictures that was over two seconds. So a worker asks, and the page
// goes on.

/** Answers a name, or null for "ask on the page" (Safari before 17 has no 3D here). */
export const ASK_RENDERER = `let name = null;
try {
	const canvas = new OffscreenCanvas(1, 1);
	const gl = canvas.getContext("webgl2") ?? canvas.getContext("webgl");
	if (gl) {
		const info = gl.getExtension("WEBGL_debug_renderer_info");
		name = String(gl.getParameter(info?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER) ?? "");
		gl.getExtension("WEBGL_lose_context")?.loseContext();
	}
} catch {}
postMessage(name);`;

/** The page's head asked already, on a first visit (early-lite.ts). */
type Asked = typeof globalThis & {
	__titanRenderer?: Promise<string | null>;
};

/** Asked by the page itself: null without any 3D, "" when the browser won't say. */
function askOnPage(): string | null {
	const canvas = document.createElement("canvas");
	const gl = canvas.getContext("webgl2") ?? canvas.getContext("webgl");
	if (!gl) {
		return null;
	}
	const info = gl.getExtension("WEBGL_debug_renderer_info");
	const name = gl.getParameter(info?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER);
	gl.getExtension("WEBGL_lose_context")?.loseContext();
	return String(name ?? "");
}

/** Null when a worker cannot say: none here, none allowed, or no 3D in it. */
const askInWorker = () =>
	new Promise<string | null>((resolve) => {
		if (
			typeof Worker === "undefined" ||
			typeof OffscreenCanvas === "undefined"
		) {
			resolve(null);
			return;
		}
		const address = URL.createObjectURL(
			new Blob([ASK_RENDERER], { type: "text/javascript" })
		);
		const worker = new Worker(address);
		const answer = (name: string | null) => {
			worker.terminate();
			URL.revokeObjectURL(address);
			resolve(name);
		};
		worker.onmessage = ({ data }: MessageEvent<string | null>) => answer(data);
		worker.onerror = () => answer(null);
	});

/**
 * The name of what draws 3D: null without any, "" when the browser won't say.
 * `calm` is the moment the page itself may be asked, when a worker cannot say.
 */
export async function rendererName(
	calm: () => Promise<void>
): Promise<string | null> {
	const asked = (globalThis as Asked).__titanRenderer ?? askInWorker();
	const name = await asked.catch(() => null);
	if (name !== null) {
		return name;
	}
	await calm();
	return askOnPage();
}
