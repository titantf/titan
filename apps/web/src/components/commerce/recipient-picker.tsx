"use client";

import { Avatar, AvatarImage } from "@hype/ui/components/avatar";
import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { Spinner } from "@hype/ui/components/spinner";
import { useQuery } from "@tanstack/react-query";
import { XIcon } from "lucide-react";
import { useEffect, useState } from "react";

import { ClassAvatarFallback } from "@/components/core/class-avatar";
import { api } from "@/lib/api-client";
import { smallAvatar } from "@/lib/avatar";
import type { Recipient } from "./types";

/** Gift recipient search (3+ characters, like the legacy dropdown). */
export function RecipientPicker({
	value,
	onChange,
	placeholder = "Search players by name or Steam ID…",
}: {
	value: Recipient | null;
	onChange: (recipient: Recipient | null) => void;
	placeholder?: string;
}) {
	const [query, setQuery] = useState("");
	const [debounced, setDebounced] = useState("");
	useEffect(() => {
		const t = setTimeout(() => setDebounced(query.trim()), 300);
		return () => clearTimeout(t);
	}, [query]);

	const { data, isFetching } = useQuery({
		enabled: debounced.length >= 3 && !value,
		queryFn: () =>
			api.get<{ items: Recipient[] }>("/api/commerce/recipients", {
				q: debounced,
			}),
		queryKey: ["commerce", "recipients", debounced],
		staleTime: 30_000,
	});

	if (value) {
		return (
			<div className="flex items-center gap-2 rounded-lg border px-2 py-1.5">
				<Avatar className="size-6">
					<AvatarImage alt="" src={smallAvatar(value.avatar)} />
					<ClassAvatarFallback seed={value.name} />
				</Avatar>
				<span className="min-w-0 flex-1 truncate text-sm">{value.name}</span>
				<Button
					aria-label="Clear recipient"
					onClick={() => onChange(null)}
					size="icon-xs"
					variant="ghost"
				>
					<XIcon />
				</Button>
			</div>
		);
	}

	return (
		<div className="space-y-1.5">
			<div className="relative">
				<Input
					aria-label="Recipient"
					onChange={(e) => setQuery(e.target.value)}
					placeholder={placeholder}
					value={query}
				/>
				{isFetching ? (
					<Spinner className="absolute top-2 right-2 size-4" />
				) : null}
			</div>
			{debounced.length >= 3 && data ? (
				<div className="max-h-48 overflow-y-auto rounded-lg border">
					{data.items.length === 0 ? (
						<p className="p-2 text-muted-foreground text-xs">
							No players found.
						</p>
					) : (
						data.items.map((r) => (
							<button
								className="flex w-full items-center gap-2 px-2 py-1.5 text-left text-sm hover:bg-muted"
								key={r.id}
								onClick={() => {
									onChange(r);
									setQuery("");
								}}
								type="button"
							>
								<Avatar className="size-6">
									<AvatarImage alt="" src={smallAvatar(r.avatar)} />
									<ClassAvatarFallback seed={r.name} />
								</Avatar>
								<span className="truncate">{r.name}</span>
								<span className="ml-auto font-mono text-muted-foreground text-xs">
									{r.steamId}
								</span>
							</button>
						))
					)}
				</div>
			) : (
				<p className="text-muted-foreground text-xs">
					Type at least 3 characters.
				</p>
			)}
		</div>
	);
}
