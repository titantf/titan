"use client";

import {
	Tabs,
	TabsContent,
	TabsList,
	TabsTrigger,
} from "@hype/ui/components/tabs";
import { Textarea } from "@hype/ui/components/textarea";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Prose } from "@/components/site/prose";
import { SkeletonOf } from "@/components/site/skullet";
import { api } from "@/lib/api-client";

/** Debounced value (for live previews). */
export function useDebounced<T>(value: T, ms = 400): T {
	const [debounced, setDebounced] = useState(value);
	useEffect(() => {
		const t = setTimeout(() => setDebounced(value), ms);
		return () => clearTimeout(t);
	}, [value, ms]);
	return debounced;
}

/** Layout only: a preview of a short post, never shown. */
const SAMPLE_PREVIEW = {
	html: "<p>A short post of a few sentences, the size most previews are. It keeps the panel the same height while the server renders it.</p><p>A second paragraph.</p>",
};

/**
 * Server-rendered markdown: Skullet's skeleton of it while `html` is still
 * being rendered (null).
 */
export function PreviewProse({ html }: { html: string | null }) {
	return (
		<SkeletonOf
			data={html === null ? null : { html }}
			label="Rendering the preview"
			sample={SAMPLE_PREVIEW}
		>
			{(value) => <Prose html={value.html} />}
		</SkeletonOf>
	);
}

/** Server-rendered (sanitized) markdown preview; replaces legacy preview_format.php + marked(). */
export function MarkdownPreview({ markdown }: { markdown: string }) {
	const debounced = useDebounced(markdown);
	const preview = useQuery({
		enabled: debounced.trim().length > 0,
		queryFn: () =>
			api.post<{ html: string }>("/api/support/help/preview", {
				markdown: debounced,
			}),
		queryKey: ["support", "preview", debounced],
		staleTime: Number.POSITIVE_INFINITY,
	});
	if (!markdown.trim()) {
		return <p className="text-muted-foreground text-sm">Nothing to preview.</p>;
	}
	if (preview.isError) {
		return (
			<p className="text-muted-foreground text-sm">Preview unavailable.</p>
		);
	}
	return <PreviewProse html={preview.isPending ? null : preview.data.html} />;
}

/** Markdown textarea with Write / Preview tabs. */
export function MarkdownEditor({
	id,
	value,
	onChange,
	placeholder,
	maxLength,
	rows = 8,
	required,
	invalid,
	describedBy,
}: {
	id?: string;
	/** Inline validation state (see `useFormErrors`). */
	invalid?: boolean;
	describedBy?: string;
	value: string;
	onChange: (value: string) => void;
	placeholder?: string;
	maxLength?: number;
	rows?: number;
	required?: boolean;
}) {
	return (
		<Tabs defaultValue="write">
			<div className="flex items-center justify-between gap-2">
				<TabsList>
					<TabsTrigger value="write">Write</TabsTrigger>
					<TabsTrigger value="preview">Preview</TabsTrigger>
				</TabsList>
				<span className="text-muted-foreground text-xs">
					Markdown supported
					{maxLength ? ` · ${value.length}/${maxLength}` : ""}
				</span>
			</div>
			<TabsContent value="write">
				<Textarea
					aria-describedby={describedBy}
					aria-invalid={invalid}
					// Named by an external Label (htmlFor = id), else by its prompt.
					aria-label={id ? undefined : (placeholder ?? "Message")}
					className="min-h-32 font-mono text-[13px]"
					id={id}
					maxLength={maxLength}
					onChange={(e) => onChange(e.target.value)}
					placeholder={placeholder}
					required={required}
					rows={rows}
					value={value}
				/>
			</TabsContent>
			<TabsContent className="min-h-32 rounded-lg border p-3" value="preview">
				<MarkdownPreview markdown={value} />
			</TabsContent>
		</Tabs>
	);
}
