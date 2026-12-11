"use client";

import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { SearchIcon } from "lucide-react";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import type { FormEvent } from "react";
import { useState } from "react";

import { api } from "@/lib/api-client";

import { toastError } from "./hooks";

/** inventory.php / collection.php search form: user id, any SteamID format or username. */
export function UserSearch({
	basePath,
	placeholder = "User ID, Steam ID or profile URL name",
}: {
	basePath: "/inventory" | "/collection";
	placeholder?: string;
}) {
	const router = useRouter();
	const [query, setQuery] = useState("");
	const [pending, setPending] = useState(false);

	async function submit(event: FormEvent) {
		event.preventDefault();
		const q = query.trim();
		if (!q) {
			return;
		}
		setPending(true);
		try {
			const { steamId } = await api.get<{ steamId: string }>(
				"/api/inventory/resolve",
				{ q }
			);
			router.push(`${basePath}/${steamId}` as Route);
		} catch (error) {
			toastError(error);
		} finally {
			setPending(false);
		}
	}

	return (
		<form className="flex w-full max-w-md gap-2" onSubmit={submit}>
			<Input
				aria-label="Search user"
				onChange={(e) => setQuery(e.target.value)}
				placeholder={placeholder}
				value={query}
			/>
			<Button disabled={pending} type="submit">
				<SearchIcon />
				Search
			</Button>
		</form>
	);
}
