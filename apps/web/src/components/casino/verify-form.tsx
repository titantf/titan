import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { SearchIcon } from "lucide-react";

/** Plain GET form (works without JS) that reloads the page with ?hash=. */
export function VerifyForm({
	action,
	defaultValue,
}: {
	action: string;
	defaultValue?: string;
}) {
	return (
		<form action={action} className="flex gap-2" method="get">
			<Input
				aria-label="Round hash"
				className="font-mono text-xs"
				defaultValue={defaultValue}
				maxLength={64}
				name="hash"
				pattern="[a-fA-F0-9]{64}"
				placeholder="365dc18dee8214ecfcac7be24c96c4a6783366d27a14cc34cb12f14b45387f3c"
				required
			/>
			<Button type="submit">
				<SearchIcon />
				Verify
			</Button>
		</form>
	);
}
