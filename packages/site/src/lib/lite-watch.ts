import { applyLook, readLook, subscribeLook } from "@/hooks/use-look";
import { EARLY_LITE } from "@/lib/slow-device";
import { toast } from "@/lib/toast";
import { watchSpeed } from "@/lib/watch-speed";
import { deviceJudged, whenJudged } from "@/lib/when-judged";

const TOAST_MS = 12_000;

/** Says once that it came on by itself, with an undo. */
function tell() {
	toast("Low performance mode is on, because this device looks slow.", {
		action: {
			label: "Undo",
			onClick: () => applyLook({ ...readLook(), lite: "off" }),
		},
		description: "You can change it in Settings, Customization.",
		duration: TOAST_MS,
		id: "lite-auto",
	});
}

/**
 * The "Auto" of low performance mode: turns it on for a weak device, or when
 * the page stays slow for about a minute. Browsers driven by a program (tests,
 * crawlers) always get the full site. It is no component:
 * instrumentation-client.ts starts it before React does its work. As a part of
 * the page it came after everything else React had to do, 14 to 17 seconds in
 * on a slow phone, and the page drew 10 to 50 pictures a second until then
 * (#5179).
 */
export function startLiteWatch(onFound: () => void = tell): void {
	const root = document.documentElement;
	// The page's head was first (early-lite.ts): the look and the cookie follow.
	if (root.hasAttribute(EARLY_LITE)) {
		root.removeAttribute(EARLY_LITE);
		applyLook(readLook());
		onFound();
	}
	let watching: boolean | null = null;
	let stop: (() => void) | undefined;
	const follow = () => {
		const { lite, liteAuto } = readLook();
		const wanted = lite === "auto" && !liteAuto && !navigator.webdriver;
		if (wanted === watching) {
			return;
		}
		// Set first: a weak device is found at once, which changes the look.
		watching = wanted;
		stop?.();
		if (!wanted) {
			deviceJudged();
			return;
		}
		stop = watchSpeed(() => {
			applyLook({ ...readLook(), liteAuto: true });
			onFound();
		});
	};
	subscribeLook(follow);
	follow();
	// What moves only on a device that keeps up starts now (judged.css).
	whenJudged(() => {
		root.setAttribute("data-judged", "");
	});
}
