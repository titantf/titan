"use client";

import { useState } from "react";

/**
 * Loads the page's new state after an answer, without the answer waiting for
 * it: a mutation whose `onSuccess` returns the load is done only when the load
 * is, and so keeps its dialog open over the old page. `reload` returns nothing
 * to wait for. Lock the buttons while `reloading`, so nothing is sent twice.
 */
export function useReloadAfterAnswer(load: () => unknown) {
	const [reloading, setReloading] = useState(false);
	const reload = () => {
		const done = () => setReloading(false);
		setReloading(true);
		Promise.resolve(load()).then(done, done);
	};
	return { reload, reloading };
}
