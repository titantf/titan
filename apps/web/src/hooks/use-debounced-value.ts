"use client";

import { useEffect, useState } from "react";

/** `value` once it stopped changing for `ms` (search boxes, live previews). */
export function useDebouncedValue<T>(value: T, ms = 400): T {
	const [debounced, setDebounced] = useState(value);
	useEffect(() => {
		const id = setTimeout(() => setDebounced(value), ms);
		return () => clearTimeout(id);
	}, [value, ms]);
	return debounced;
}
