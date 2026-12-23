"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useCallback, useRef } from "react";

/**
 * A dialog's open state, kept in the address (`?param=value`): Back closes
 * it, and Forward and a reload open it again. Use one `param` and `value`
 * once on a page.
 */
export function useDialogInAddress(param: string, value: string) {
	const search = useSearchParams();
	const pathname = usePathname();
	const open = search.get(param) === value;
	/** This page put the open dialog in the history, so Back takes it out. */
	const pushed = useRef<boolean>(false);

	const setOpen = useCallback(
		(next: boolean) => {
			const url = new URL(window.location.href);
			if (next) {
				url.searchParams.set(param, value);
				window.history.pushState(null, "", url);
				pushed.current = true;
				return;
			}
			if (pushed.current) {
				pushed.current = false;
				window.history.back();
				return;
			}
			url.searchParams.delete(param);
			window.history.replaceState(null, "", `${pathname}${url.search}`);
		},
		[param, pathname, value]
	);
	return [open, setOpen] as const;
}
