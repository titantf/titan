"use client";

import { Skeleton } from "@hype/ui/components/skeleton";
import {
	Tabs,
	TabsContent,
	TabsList,
	TabsTrigger,
} from "@hype/ui/components/tabs";
import { Textarea } from "@hype/ui/components/textarea";
import { useQuery } from "@tanstack/react-query";
import type { Route } from "next";
import Link from "next/link";
import { useState } from "react";

import { api } from "@/lib/api-client";

import { RichText } from "./rich-text";

/** Markdown textarea with a server-rendered preview tab (legacy preview_format.php). */
export function MarkdownEditor({
	value,
	onChange,
	placeholder,
	maxLength = 5000,
	rows = 8,
	id,
	"aria-label": ariaLabel,
}: {
	value: string;
	onChange: (value: string) => void;
	placeholder?: string;
	maxLength?: number;
	rows?: number;
	id?: string;
	/** Accessible name when no `<label htmlFor={id}>` points at the textarea. */
	"aria-label"?: string;
}) {
	const [tab, setTab] = useState<string>("write");
	const preview = useQuery({
		enabled: tab === "preview",
		queryFn: () =>
			api.post<{ html: string }>("/api/core/format/preview", {
				content: value,
			}),
		queryKey: ["core", "format-preview", value],
		staleTime: 60_000,
	});
	return (
		<Tabs onValueChange={(v) => setTab(String(v))} value={tab}>
			<div className="flex items-center justify-between gap-2">
				<TabsList>
					<TabsTrigger value="write">Write</TabsTrigger>
					<TabsTrigger value="preview">Preview</TabsTrigger>
				</TabsList>
				<Link
					className="text-muted-foreground text-xs hover:underline"
					href={"/formatting" as Route}
					target="_blank"
				>
					Formatting help
				</Link>
			</div>
			<TabsContent value="write">
				<Textarea
					aria-label={ariaLabel}
					id={id}
					maxLength={maxLength}
					onChange={(e) => onChange(e.target.value)}
					placeholder={placeholder}
					rows={rows}
					value={value}
				/>
				<p className="mt-1 text-right font-mono text-muted-foreground text-xs tabular-nums">
					{value.length}/{maxLength}
				</p>
			</TabsContent>
			<TabsContent value="preview">
				<div className="min-h-32 rounded-lg border p-3">
					{preview.isPending ? (
						<Skeleton className="h-20" />
					) : (
						<RichText html={preview.data?.html ?? ""} />
					)}
				</div>
			</TabsContent>
		</Tabs>
	);
}
