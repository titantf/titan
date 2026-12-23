// The collections whose other half was already suggested on this PC
// (localStorage): each is suggested once (#1542).
import { useCallback, useState } from "react";

export const SUGGESTED_KEY = "titan.downloads.suggested";

export function readSuggested(): string[] {
	try {
		const saved: unknown = JSON.parse(
			localStorage.getItem(SUGGESTED_KEY) ?? "[]"
		);
		return Array.isArray(saved)
			? saved.filter((key): key is string => typeof key === "string")
			: [];
	} catch {
		// Storage blocked or not ours to read: nothing was suggested.
		return [];
	}
}

export function useSuggested(): [string[], (key: string) => void] {
	const [seen, setSeen] = useState<string[]>(readSuggested);
	const add = useCallback((key: string) => {
		const next = [...new Set([...readSuggested(), key])];
		setSeen(next);
		try {
			localStorage.setItem(SUGGESTED_KEY, JSON.stringify(next));
		} catch {
			// Storage blocked: remembered until the page closes.
		}
	}, []);
	return [seen, add];
}
