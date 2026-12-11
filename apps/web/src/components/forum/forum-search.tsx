"use client";

import { Input } from "@hype/ui/components/input";
import { SearchIcon } from "lucide-react";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { SEARCH_MIN_LENGTH } from "./types";

export function ForumSearch({
	initial,
	category,
}: {
	initial: string;
	category: string | null;
}) {
	const router = useRouter();
	const [value, setValue] = useState(initial);
	const tooShort = value.trim().length < SEARCH_MIN_LENGTH;
	return (
		<form
			className="relative"
			onSubmit={(e) => {
				e.preventDefault();
				if (tooShort) {
					return;
				}
				const base = category ? `/forum/category/${category}` : "/forum";
				const q = encodeURIComponent(value.trim());
				router.push(`${base}?feed=search&q=${q}` as Route);
			}}
		>
			<SearchIcon className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2" />
			<Input
				aria-label="Search threads"
				autoFocus
				className="h-10 pl-9"
				maxLength={100}
				onChange={(e) => setValue(e.target.value)}
				placeholder="Type 5 or more characters to search…"
				value={value}
			/>
		</form>
	);
}
