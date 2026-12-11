"use client";

import { useEffect } from "react";

/** Opens the browser print dialog once mounted (legacy print.php). */
export function PrintOnLoad() {
	useEffect(() => {
		const t = setTimeout(() => window.print(), 300);
		return () => clearTimeout(t);
	}, []);
	return null;
}
