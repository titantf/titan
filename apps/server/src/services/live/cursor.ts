// The cursor of a live stream: the SSE id of every frame, `live` of `ready`
// and `reset`, and what a client sends back in `Last-Event-ID` or `?live=`.
//
// It is a position in the hub (./hub.ts), sealed. The position counts every
// hint of the process, also the ones a stream may not receive (orders, key
// payments, console commands), so a readable position would tell a signed-out
// visitor how busy those are. Sealed, a cursor says nothing: one AES block
// under a key made at process start, with random filler, so two cursors of
// the same position differ and no cursor can be compared with another.
//
// A client treats the cursor as an opaque string and only ever hands it back.
// A cursor of another process, a changed one or a made-up one does not open:
// the stream then answers `resumed: false` and the client refetches.
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const ALGORITHM = "aes-128-ecb";
const BLOCK_BYTES = 16;
/** Bytes 0 to 5: the position. */
const SEQ_BYTES = 6;
/** Bytes 6 to 9 are zero: a block that opens with anything else is not ours. */
const CHECK_OFFSET = 6;
/** Bytes 10 to 15: random filler. */
const FILLER_OFFSET = 10;

/** Length of every cursor: one block as base64url. */
export const LIVE_CURSOR_LENGTH = 22;
/** Highest position a cursor can hold. */
export const LIVE_CURSOR_MAX_SEQ = 2 ** (SEQ_BYTES * 8) - 1;

const CURSOR_RE = /^[A-Za-z0-9_-]{22}$/u;

export class CursorSeal {
	private readonly key = randomBytes(BLOCK_BYTES);

	/** The cursor of position `seq`; a new string on every call. */
	seal(seq: number): string {
		if (!(Number.isInteger(seq) && seq >= 0 && seq <= LIVE_CURSOR_MAX_SEQ)) {
			throw new RangeError("live cursor position out of range");
		}
		const block = randomBytes(BLOCK_BYTES);
		block.writeUIntBE(seq, 0, SEQ_BYTES);
		block.fill(0, CHECK_OFFSET, FILLER_OFFSET);
		const cipher = createCipheriv(ALGORITHM, this.key, null);
		cipher.setAutoPadding(false);
		return Buffer.concat([cipher.update(block), cipher.final()]).toString(
			"base64url"
		);
	}

	/** The position of a cursor this seal made, else null. */
	open(cursor: string | null | undefined): number | null {
		if (!(cursor && CURSOR_RE.test(cursor))) {
			return null;
		}
		const decipher = createDecipheriv(ALGORITHM, this.key, null);
		decipher.setAutoPadding(false);
		const block = Buffer.concat([
			decipher.update(Buffer.from(cursor, "base64url")),
			decipher.final(),
		]);
		if (
			block.length !== BLOCK_BYTES ||
			block.readUInt32BE(CHECK_OFFSET) !== 0
		) {
			return null;
		}
		return block.readUIntBE(0, SEQ_BYTES);
	}
}
