"use client";

import { useSearchParams } from "next/navigation";
import { useState } from "react";

import { parseMineFilters } from "./mine-list";

/**
 * The search and filters of My pets, started from the address. Not from the
 * server: Back brings the page as it was first sent, while the address has the
 * choices made since.
 */
export function useMineFilters() {
	const params = useSearchParams();
	return useState(() => parseMineFilters(Object.fromEntries(params)));
}
