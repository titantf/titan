// The frames of the Discord gateway, read without trusting them
// (presence-gateway.ts).

export interface GatewayPayload {
	d?: unknown;
	op: number;
	s?: number | null;
	t?: string | null;
}

/** A frame from the gateway, or null for anything else. */
export function parsePayload(data: unknown): GatewayPayload | null {
	if (typeof data !== "string") {
		return null;
	}
	try {
		const parsed: unknown = JSON.parse(data);
		if (
			parsed &&
			typeof parsed === "object" &&
			typeof (parsed as GatewayPayload).op === "number"
		) {
			return parsed as GatewayPayload;
		}
	} catch {
		// Not JSON: ignored below.
	}
	return null;
}

/** One field of a frame's data; undefined when it is no object. */
export function field(value: unknown, key: string): unknown {
	return value && typeof value === "object"
		? (value as Record<string, unknown>)[key]
		: undefined;
}
