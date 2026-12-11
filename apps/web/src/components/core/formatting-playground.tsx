"use client";

import { useState } from "react";

import { SectionTitle } from "@/components/site/section-title";

import { MarkdownEditor } from "./markdown-editor";

const SAMPLE = `# Hello!
**Bold**, *italics* and \`code\`.

> A quote

[spoiler]Hidden until you click[/spoiler] · [color: green]green text[/color]

[center]Centered[/center]
[video]https://www.youtube.com/watch?v=rRzxEiBLQCA[/video]`;

export function FormattingPlayground() {
	const [value, setValue] = useState(SAMPLE);
	return (
		<section aria-labelledby="playground" className="mt-10 space-y-4">
			<SectionTitle id="playground">Try it</SectionTitle>
			<div className="bg-card rounded-2xl p-4">
				<MarkdownEditor
					aria-label="Formatting playground"
					onChange={setValue}
					rows={10}
					value={value}
				/>
			</div>
		</section>
	);
}
