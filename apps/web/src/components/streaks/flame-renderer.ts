/**
 * Draws the streak flames. A flame is one continuous body of fire, worked out
 * per pixel by a small WebGL shader: noise that rises and tears the edge of a
 * teardrop into tongues, hot at the avatar and cooler to the tip, with a few
 * embers above it.
 *
 * One hidden WebGL canvas serves every flame on the page. Browsers allow only
 * a handful of WebGL contexts, and the tiers dialog alone shows 25 fires, so
 * each flame is a plain 2D canvas: per frame the shader draws it into the
 * shared canvas and the result is copied across. Flames off screen are
 * skipped and the loop stops when none is left. Reduced motion gets one still
 * frame. No WebGL: `onUnsupported` runs and the CSS shows a still glow.
 */

/** How a flame burns (streak-tiers.ts picks one for each streak height). */
export interface FlameLook {
	/** Height of the fire above the avatar's top, in avatar radii. */
	height: number;
	/** Strength of the whole flame, 0 to 1. */
	power: number;
	/** Embers rising above the flame, 0 to 6. */
	sparks: number;
	/** How fast the fire rises, in avatar radii a second. */
	speed: number;
}

/**
 * The canvas box around the avatar, in avatar widths: 0.45 to each side, 1.1
 * above its top, and down to 0.8 of its height. streak-fire.css sets the same
 * box (`.streak-fire`).
 */
export const FLAME_BOX = { above: 1.1, below: 0.8, side: 0.45 } as const;

const BOX_WIDTH = 1 + FLAME_BOX.side * 2;
const BOX_HEIGHT = FLAME_BOX.above + FLAME_BOX.below;
const MAX_DPR = 2;
/** Draw at most this often, so 120 Hz and 144 Hz screens do not double the work. */
const MIN_FRAME_MS = 15;

const VERTEX = "attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}";

const FRAGMENT = `
precision highp float;
uniform vec2 uCenter;
uniform float uRadius;
uniform float uTime;
uniform float uSeed;
uniform vec3 uColor;
uniform float uHeight;
uniform float uSpeed;
uniform float uPower;
uniform float uSparks;
uniform float uLight;

float hash(vec2 p) {
	vec3 q = fract(vec3(p.xyx) * 0.1031);
	q += dot(q, q.yzx + 33.33);
	return fract((q.x + q.y) * q.z);
}

float noise(vec2 p) {
	vec2 i = floor(p);
	vec2 f = fract(p);
	f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
	return mix(
		mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
		mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
		f.y
	);
}

float fbm(vec2 p) {
	float sum = 0.0;
	float amp = 0.5;
	for (int i = 0; i < 3; i++) {
		sum += amp * noise(p);
		p = mat2(1.6, -1.2, 1.2, 1.6) * p + 7.3;
		amp *= 0.5;
	}
	return sum / 0.875;
}

void main() {
	// Avatar space: its centre is 0,0 and its rim is 1 away, y up.
	vec2 p = (gl_FragCoord.xy - uCenter) / uRadius;
	float t = uTime;
	float top = 1.0 + uHeight;
	float u = clamp(p.y / top, 0.0, 1.3);

	// The flame leans slowly as a whole and its upper part wavers.
	float lean = (noise(vec2(t * 0.45 + uSeed, 1.7)) - 0.5) * 0.5;
	float waver = (noise(vec2(p.y * 1.1 - t * uSpeed * 0.8, uSeed + 9.0)) - 0.5) * 0.45;
	float x = p.x - (lean + waver) * u * u * (0.45 + uHeight * 0.4);

	// An egg round the avatar: a ring a little wider than it below the
	// middle, drawn out upwards and narrowing above it. "shape" is how far
	// inside the egg a point is.
	float rim = 1.16;
	float stretch = top / rim;
	vec2 egg = vec2(x * (1.0 + 0.75 * u * u), p.y > 0.0 ? p.y / stretch : p.y);
	float shape = rim - length(egg);

	// Rising noise, bent by a slower one, tears the egg into tongues: calm
	// at the base, ragged at the top.
	vec2 q = vec2(x * 2.0 + uSeed * 3.1, p.y * 0.85 - t * uSpeed);
	q += (fbm(q * 0.5 + vec2(4.0, -t * 0.3)) - 0.5) * 0.8;
	float n = fbm(q);
	float heat = shape + (n - 0.5) * mix(0.22, 1.1, min(u, 1.0));
	// Nothing round the lower half of the avatar or at the canvas edges.
	float lower = smoothstep(-0.72, 0.05, p.y);
	heat *= lower;
	heat -= smoothstep(2.8, 3.15, p.y) + smoothstep(1.55, 1.85, abs(p.x));

	// Tip, body and core of the tier colour: deeper and redder where it is
	// cool, towards white where it is hot. A light page keeps more colour.
	vec3 tip = mix(pow(uColor, vec3(1.9)) * 0.92, pow(uColor, vec3(1.3)), uLight);
	vec3 mid = mix(uColor, pow(uColor, vec3(1.12)), uLight);
	vec3 core = mix(pow(uColor, vec3(0.4)), vec3(1.0), mix(0.62, 0.38, uLight));
	vec3 color = mix(tip, mid, smoothstep(0.02, 0.3, heat));
	color = mix(color, core, smoothstep(0.28, 0.78, heat));
	float alpha = smoothstep(0.0, 0.14, heat);

	// A soft, steady glow of the colour round the fire, so it has no hard edge.
	float glow = smoothstep(-0.5, 0.06, shape) * lower * mix(0.2, 0.1, uLight);
	color = mix(mid, color, alpha);
	alpha = max(alpha, glow);

	// Embers: small bright points that leave the top of the flame and fade.
	float embers = 0.0;
	float size = max(0.04, 1.2 / uRadius);
	for (int i = 0; i < 6; i++) {
		float k = float(i);
		if (k >= uSparks) {
			break;
		}
		float clock = t * (0.38 + 0.17 * hash(vec2(k, uSeed))) + hash(vec2(uSeed, k + 3.0));
		float life = fract(clock);
		float born = floor(clock);
		float x0 = (hash(vec2(born, k + uSeed)) - 0.5) * 1.3;
		vec2 at = vec2(
			x0 * (1.0 - 0.35 * life) + sin(life * 5.0 + born) * 0.1 + lean * life,
			top * 0.72 + life * (top * 0.28 + 0.5)
		);
		float fade = smoothstep(0.0, 0.12, life) * pow(1.0 - life, 1.4);
		float r = size * (1.0 - 0.5 * life);
		embers += fade * (1.0 - smoothstep(r * 0.25, r, distance(p, at)));
	}
	embers = min(embers, 1.0);
	color = mix(color, core, embers);
	alpha = max(alpha, embers);

	alpha *= uPower;
	gl_FragColor = vec4(color * alpha, alpha);
}
`;

const UNIFORMS = [
	"uCenter",
	"uRadius",
	"uTime",
	"uSeed",
	"uColor",
	"uHeight",
	"uSpeed",
	"uPower",
	"uSparks",
	"uLight",
] as const;

type Uniforms = Record<(typeof UNIFORMS)[number], WebGLUniformLocation | null>;

interface Flame {
	canvas: HTMLCanvasElement;
	color: [number, number, number];
	ctx: CanvasRenderingContext2D;
	look: FlameLook;
	onUnsupported?: () => void;
	seed: number;
	/** Drawn at least once at its current size, colour and look. */
	settled: boolean;
	visible: boolean;
}

interface Stage {
	canvas: HTMLCanvasElement;
	gl: WebGLRenderingContext;
	uniforms: Uniforms;
}

const flames = new Set<Flame>();
let stage: Stage | null = null;
/** WebGL cannot draw the flames here: every flame shows the still glow. */
let unsupported = false;
let frame = 0;
let lastFrame = 0;
let seeds = 0;
let light = false;
let still = false;
let watching = false;
let probe: CanvasRenderingContext2D | null = null;

function compile(gl: WebGLRenderingContext, type: number, source: string) {
	const shader = gl.createShader(type);
	if (!shader) {
		return null;
	}
	gl.shaderSource(shader, source);
	gl.compileShader(shader);
	return gl.getShaderParameter(shader, gl.COMPILE_STATUS) ? shader : null;
}

function build(canvas: HTMLCanvasElement): Stage | null {
	const gl = canvas.getContext("webgl", {
		alpha: true,
		antialias: false,
		depth: false,
		powerPreference: "low-power",
		premultipliedAlpha: true,
		stencil: false,
	});
	// The rising noise needs highp: at mediump it breaks into blocks after a
	// few seconds on the clock.
	const precise = gl?.getShaderPrecisionFormat(
		gl.FRAGMENT_SHADER,
		gl.HIGH_FLOAT
	);
	if (!(gl && precise && precise.precision > 0)) {
		return null;
	}
	const vertex = compile(gl, gl.VERTEX_SHADER, VERTEX);
	const fragment = compile(gl, gl.FRAGMENT_SHADER, FRAGMENT);
	const program = gl.createProgram();
	if (!(vertex && fragment && program)) {
		return null;
	}
	gl.attachShader(program, vertex);
	gl.attachShader(program, fragment);
	gl.linkProgram(program);
	if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
		return null;
	}
	// biome-ignore lint/correctness/useHookAtTopLevel: WebGL's useProgram, not a React hook
	gl.useProgram(program);
	// One triangle that covers the whole viewport.
	gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
	gl.bufferData(
		gl.ARRAY_BUFFER,
		new Float32Array([-1, -1, 3, -1, -1, 3]),
		gl.STATIC_DRAW
	);
	const at = gl.getAttribLocation(program, "a");
	gl.enableVertexAttribArray(at);
	gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);
	gl.disable(gl.BLEND);
	gl.enable(gl.SCISSOR_TEST);
	gl.clearColor(0, 0, 0, 0);
	const uniforms = {} as Uniforms;
	for (const name of UNIFORMS) {
		uniforms[name] = gl.getUniformLocation(program, name);
	}
	return { canvas, gl, uniforms };
}

function fail() {
	unsupported = true;
	stage = null;
	for (const flame of flames) {
		flame.onUnsupported?.();
	}
}

function getStage(): Stage | null {
	if (stage || unsupported) {
		return stage;
	}
	const canvas = document.createElement("canvas");
	canvas.addEventListener("webglcontextlost", (event) => {
		// Keep the canvas, so the browser can hand the context back.
		event.preventDefault();
		stage = null;
	});
	canvas.addEventListener("webglcontextrestored", () => {
		stage = build(canvas);
		if (stage) {
			for (const flame of flames) {
				flame.settled = false;
			}
			schedule();
		} else {
			fail();
		}
	});
	stage = build(canvas);
	if (!stage) {
		fail();
	}
	return stage;
}

/** The tier colour of a flame (`--streak-color` in streak-fire.css) as 0 to 1. */
function readColor(el: Element): [number, number, number] {
	const value = getComputedStyle(el).getPropertyValue("--streak-color").trim();
	probe ??= document
		.createElement("canvas")
		.getContext("2d", { willReadFrequently: true });
	if (!(probe && value)) {
		return [1, 0.31, 0];
	}
	// The canvas resolves any CSS colour (hex, oklch, color-mix) to sRGB.
	probe.clearRect(0, 0, 1, 1);
	probe.fillStyle = "#ff5000";
	probe.fillStyle = value;
	probe.fillRect(0, 0, 1, 1);
	const [r = 255, g = 80, b = 0] = probe.getImageData(0, 0, 1, 1).data;
	return [r / 255, g / 255, b / 255];
}

function draw(flame: Flame, now: number) {
	const { canvas, ctx, look } = flame;
	const { width, height } = canvas;
	const target = getStage();
	if (!(target && width > 0 && height > 0)) {
		return;
	}
	const { gl, uniforms } = target;
	if (target.canvas.width < width || target.canvas.height < height) {
		target.canvas.width = Math.max(target.canvas.width, width);
		target.canvas.height = Math.max(target.canvas.height, height);
	}
	const avatar = width / BOX_WIDTH;
	gl.viewport(0, 0, width, height);
	gl.scissor(0, 0, width, height);
	gl.clear(gl.COLOR_BUFFER_BIT);
	gl.uniform2f(uniforms.uCenter, width / 2, (FLAME_BOX.below - 0.5) * avatar);
	gl.uniform1f(uniforms.uRadius, avatar / 2);
	// A still flame is the same picture every time it is drawn.
	gl.uniform1f(uniforms.uTime, still ? 4 : now / 1000);
	gl.uniform1f(uniforms.uSeed, flame.seed);
	gl.uniform3f(uniforms.uColor, ...flame.color);
	gl.uniform1f(uniforms.uHeight, look.height);
	gl.uniform1f(uniforms.uSpeed, look.speed);
	gl.uniform1f(uniforms.uPower, look.power);
	gl.uniform1f(uniforms.uSparks, look.sparks);
	gl.uniform1f(uniforms.uLight, light ? 1 : 0);
	gl.drawArrays(gl.TRIANGLES, 0, 3);
	// WebGL counts rows from the bottom, the 2D canvas from the top.
	ctx.clearRect(0, 0, width, height);
	ctx.drawImage(
		target.canvas,
		0,
		target.canvas.height - height,
		width,
		height,
		0,
		0,
		width,
		height
	);
	flame.settled = true;
}

function tick(now: number) {
	frame = 0;
	if (now - lastFrame >= MIN_FRAME_MS) {
		lastFrame = now;
		for (const flame of flames) {
			if (flame.visible && !(still && flame.settled)) {
				draw(flame, now);
			}
		}
	}
	schedule();
}

function schedule() {
	if (frame || unsupported) {
		return;
	}
	for (const flame of flames) {
		if (flame.visible && !(still && flame.settled)) {
			frame = requestAnimationFrame(tick);
			return;
		}
	}
}

function repaint() {
	for (const flame of flames) {
		flame.color = readColor(flame.canvas);
		flame.settled = false;
	}
	schedule();
}

/** Follow the page theme and the reduced motion setting, once. */
function watch() {
	if (watching) {
		return;
	}
	watching = true;
	const root = document.documentElement;
	light = !root.classList.contains("dark");
	new MutationObserver(() => {
		light = !root.classList.contains("dark");
		repaint();
	}).observe(root, { attributeFilter: ["class"], attributes: true });
	const reduced = matchMedia("(prefers-reduced-motion: reduce)");
	still = reduced.matches;
	reduced.addEventListener("change", () => {
		still = reduced.matches;
		repaint();
	});
}

/**
 * Light a flame on `canvas`, which fills the `.streak-fire` box of its avatar.
 * Returns the function that puts it out.
 */
export function mountFlame(
	canvas: HTMLCanvasElement,
	look: FlameLook,
	onUnsupported?: () => void
): () => void {
	const ctx = canvas.getContext("2d");
	if (!ctx || unsupported) {
		onUnsupported?.();
		return () => undefined;
	}
	watch();
	seeds += 1;
	const flame: Flame = {
		canvas,
		color: readColor(canvas),
		ctx,
		look,
		onUnsupported,
		// Spread the flames along the noise, so no two burn alike.
		seed: (seeds * 7.31) % 97,
		settled: false,
		visible: false,
	};
	flames.add(flame);
	const sized = new ResizeObserver(([entry]) => {
		const box = entry?.contentRect;
		if (!box) {
			return;
		}
		const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
		const width = Math.round(box.width * dpr);
		// Keep the shader's box exact, whatever the rounding of the layout.
		const height = Math.round((width * BOX_HEIGHT) / BOX_WIDTH);
		if (canvas.width !== width || canvas.height !== height) {
			canvas.width = width;
			canvas.height = height;
			flame.settled = false;
			// Resizing empties the canvas: fill it before the next paint.
			if (flame.visible) {
				draw(flame, performance.now());
			}
		}
		schedule();
	});
	sized.observe(canvas);
	const seen = new IntersectionObserver(
		([entry]) => {
			flame.visible = entry?.isIntersecting ?? false;
			schedule();
		},
		{ rootMargin: "64px" }
	);
	seen.observe(canvas);
	return () => {
		sized.disconnect();
		seen.disconnect();
		flames.delete(flame);
	};
}
