import { useCallback, useLayoutEffect, useRef } from "react";

/**
 * `handler` as a function that stays the same between renders and always runs
 * the newest one. For a long list: a handler that is new on every render of
 * the page makes React draw every row again, whatever changed. Call it from
 * events only, never while rendering.
 */
export function useSteadyHandler<Args extends unknown[], Result>(
	handler: (...args: Args) => Result
): (...args: Args) => Result {
	const latest = useRef(handler);
	useLayoutEffect(() => {
		latest.current = handler;
	}, [handler]);
	return useCallback((...args: Args) => latest.current(...args), []);
}
