// The startup splash: the Titan mark on the theme background, drawn by
// index.html from the very first frame (the window itself stays hidden until
// the frame colours are set, see src-tauri/src/window_chrome.rs). Once the
// app shell has painted with its fonts, the splash fades out and is removed.

/** Longest wait for the bundled fonts before the splash goes anyway. */
const FONT_WAIT_MS = 1000;
/** Matches the `#splash` opacity transition in index.html, plus a margin. */
const FADE_MS = 260;

let dismissed = false;

const nextFrame = () =>
	new Promise<void>((resolve) => {
		requestAnimationFrame(() => resolve());
	});

const fontsReady = () =>
	Promise.race([
		document.fonts.ready.then(() => undefined),
		new Promise<void>((resolve) => {
			setTimeout(resolve, FONT_WAIT_MS);
		}),
	]);

/** Fades out and removes the splash (once; later calls do nothing). */
export async function dismissSplash(): Promise<void> {
	if (dismissed) {
		return;
	}
	dismissed = true;
	const splash = document.querySelector<HTMLElement>("#splash");
	await fontsReady();
	// Two frames: the shell's first frame has been painted under the splash.
	await nextFrame();
	await nextFrame();
	document.documentElement.dataset.appReady = "";
	if (!splash) {
		return;
	}
	splash.dataset.state = "hidden";
	setTimeout(() => splash.remove(), FADE_MS);
}
