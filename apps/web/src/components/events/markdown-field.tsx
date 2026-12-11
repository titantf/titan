"use client";

import { Button } from "@hype/ui/components/button";
import { Textarea } from "@hype/ui/components/textarea";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Prose } from "@/components/site/prose";
import { api } from "@/lib/api-client";

/** Markdown textarea with a server-rendered (sanitized) live preview tab. */
export function MarkdownField({
	value,
	onChange,
	placeholder,
	rows = 8,
	maxLength,
	id,
}: {
	value: string;
	onChange: (value: string) => void;
	placeholder?: string;
	rows?: number;
	maxLength?: number;
	id?: string;
}) {
	const [tab, setTab] = useState<"write" | "preview">("write");
	const preview = useQuery({
		enabled: tab === "preview" && value.trim().length > 0,
		queryFn: () =>
			api.post<{ html: string }>("/api/events/preview", { markdown: value }),
		queryKey: ["events", "preview", value],
		staleTime: Number.POSITIVE_INFINITY,
	});
	return (
		<div className="overflow-hidden rounded-lg border">
			<div className="bg-muted/40 flex gap-1 border-b p-1">
				{(["write", "preview"] as const).map((t) => (
					<Button
						key={t}
						onClick={() => setTab(t)}
						size="xs"
						type="button"
						variant={tab === t ? "secondary" : "ghost"}
					>
						{t === "write" ? "Write" : "Preview"}
					</Button>
				))}
			</div>
			{tab === "write" ? (
				<Textarea
					className="rounded-none border-0 focus-visible:ring-0"
					id={id}
					maxLength={maxLength}
					onChange={(e) => onChange(e.target.value)}
					placeholder={placeholder}
					rows={rows}
					value={value}
				/>
			) : (
				<div className="min-h-24 p-3">
					{value.trim() ? (
						<Prose html={preview.data?.html ?? ""} />
					) : (
						<p className="text-muted-foreground text-sm">Nothing to preview.</p>
					)}
				</div>
			)}
		</div>
	);
}
