// Shared virtual clock of the soak harness and the API child process.
//
// virtual(now) = base + (realNow - base) * speed
//
// Both processes install the same function from SOAK_CLOCK_BASE / SOAK_SPEED,
// so they agree on "now" without any IPC. speed = 1 is real time (no patch).
// Only the GAME clock is scaled: `performance.now()` (the batch time budget,
// request timeouts) stays real, like a faster match on the same hardware.

const RealDate = Date;
export const realNow = () => RealDate.now();

export function installClock(base: number, speed: number) {
	if (speed === 1) {
		return;
	}
	const virt = () => base + (RealDate.now() - base) * speed;
	globalThis.Date = new Proxy(RealDate, {
		construct(target, args, newTarget) {
			return args.length === 0
				? new target(virt())
				: Reflect.construct(target, args, newTarget);
		},
		get(target, prop, receiver) {
			if (prop === "now") {
				return () => Math.floor(virt());
			}
			return Reflect.get(target, prop, receiver);
		},
	});
}

export function installClockFromEnv() {
	const base = Number(process.env.SOAK_CLOCK_BASE ?? "0");
	const speed = Number(process.env.SOAK_SPEED ?? "1");
	if (base > 0 && Number.isFinite(speed) && speed > 0) {
		installClock(base, speed);
	}
}
