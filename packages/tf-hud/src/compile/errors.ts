/** A layout that is valid in shape but cannot be built, with a message for the user. */
export class HudCompileError extends Error {
	constructor(message: string, options?: ErrorOptions) {
		super(message, options);
		this.name = "HudCompileError";
	}
}
