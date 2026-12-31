// Settings > Game > Chat prefix (#814): only there while signed in and
// titan.tf has said what the player may pick.
import { OptionSelect } from "@hype/ui/components/option-select";

import { prefixOptions } from "../lib/chat-prefix";
import type { useChatPrefix } from "../lib/use-chat-prefix";
import { Row } from "./settings-rows";

export function ChatPrefixRow({
	pick,
	prefix,
	saving,
}: ReturnType<typeof useChatPrefix>) {
	if (!prefix) {
		return null;
	}
	return (
		<Row id="chat-prefix" setting="chat-prefix">
			<OptionSelect
				className="w-56"
				disabled={saving !== undefined}
				id="chat-prefix"
				onValueChange={pick}
				options={prefixOptions(prefix)}
				value={String(saving ?? prefix.value)}
			/>
		</Row>
	);
}
