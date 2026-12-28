"use client";

import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { SearchIcon } from "lucide-react";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { useT } from "@/i18n/provider";

import { api } from "@/lib/api-client";

import { toastError } from "./hooks";

/** inventory.php / collection.php search form: user id, any SteamID format or username. */
export function UserSearch({
	basePath,
	placeholder,
}: {
	/** The tab of the player's profile it opens (#3638). */
	basePath: "/inventory" | "/collection";
	placeholder?: string;
}) {
	const t = useT();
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
			router.push(`/u/${steamId}${basePath}` as Route);
		} catch (error) {
			toastError(error);
		} finally {
			setPending(false);
		}
	}

	return (
		<form className="flex w-full max-w-md gap-2" onSubmit={submit}>
			<Input
				aria-label={t("Search user")}
				onChange={(e) => setQuery(e.target.value)}
				placeholder={placeholder ?? t("User ID, Steam ID or profile URL name")}
				value={query}
			/>
			<Button busy={pending} type="submit">
				<SearchIcon />
				{t("Search")}
			</Button>
		</form>
	);
}
