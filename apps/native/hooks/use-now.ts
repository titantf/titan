import { useSyncExternalStore } from "react";

import { createClock } from "@/lib/clock";

const clock = createClock();

/** The time for countdowns and "3m ago": moves every 30 s and on return to the app. */
export const useNow = (): number =>
	useSyncExternalStore(clock.subscribe, clock.read, clock.read);
