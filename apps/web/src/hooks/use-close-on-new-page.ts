"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";

/**
 * Runs `close` when another page opens. For a menu or a wallet of the rail,
 * which stays from page to page: a page opened with Ctrl K came up behind it.
 */
export function useCloseOnNewPage(close: () => void): void {
	const pathname = usePathname();
	const at = useRef(pathname);
	const run = useRef(close);
	run.current = close;
	useEffect(() => {
		if (at.current !== pathname) {
			at.current = pathname;
			run.current();
		}
	}, [pathname]);
}
