import { Button } from "@hype/ui/components/button";
import { Field, FieldDescription, FieldLabel } from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";
import { FlaskConicalIcon } from "lucide-react";
import type { ReactNode } from "react";

/**
 * The feed's address with "Test this feed" next to it (under it on a phone).
 * The form owns the value, the error and the test.
 */
export function FeedUrlField({
	id,
	value,
	error,
	invalid,
	testing,
	onChange,
	onTest,
}: {
	id: string;
	value: string;
	/** The message under the field, if there is one. */
	error: ReactNode;
	/** `aria-invalid` and `aria-describedby` for the input. */
	invalid: { "aria-describedby"?: string; "aria-invalid"?: true };
	testing: boolean;
	onChange: (url: string) => void;
	onTest: () => void;
}) {
	return (
		<Field>
			<FieldLabel htmlFor={id}>Feed address</FieldLabel>
			<div className="flex flex-col gap-2 sm:flex-row">
				<Input
					autoComplete="off"
					className="min-w-0 flex-1"
					id={id}
					inputMode="url"
					onChange={(e) => onChange(e.target.value)}
					placeholder="https://news.example.com/feed.xml"
					required
					type="url"
					value={value}
					{...invalid}
				/>
				<Button
					disabled={testing}
					onClick={onTest}
					type="button"
					variant="outline"
				>
					<FlaskConicalIcon />
					{testing ? "Testing…" : "Test this feed"}
				</Button>
			</div>
			{error}
			<FieldDescription>
				Public https addresses only. The test fetches it once and posts nothing.
			</FieldDescription>
		</Field>
	);
}
