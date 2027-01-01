// Why the window has to stay while the launcher is in the tray or TF2 runs:
// Windows lets it go otherwise (src-tauri/src/unload.rs), and what only the
// page knows goes with it. There can be more than one reason at a time.
import { useEffect } from "react";

import { call } from "./tauri";

/** Says `true` for the first hold and `false` once the last one is let go. */
export function countHolds(tell: (keep: boolean) => void) {
	let holds = 0;
	return () => {
		holds += 1;
		if (holds === 1) {
			tell(true);
		}
		return () => {
			holds -= 1;
			if (holds === 0) {
				tell(false);
			}
		};
	};
}

const hold = countHolds((keep) => {
	call("keep_window", { keep }).catch(() => undefined);
});

/** Keeps the window for as long as `keep` is true here. */
export function useKeepWindow(keep: boolean) {
	useEffect(() => (keep ? hold() : undefined), [keep]);
}
