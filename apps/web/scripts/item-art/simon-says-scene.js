// Simon Says (titan#1245), built in code on the shared item stage
// (item-art-stage.js).
//
//   paddle   a round wooden paddle with a red rim, its face painted cream
//            with "SIMON SAYS" and an up and a down arrow
//   handle   a turned wooden handle, wrapped in blue cord
import {
	CircleGeometry,
	CylinderGeometry,
	Group,
	Mesh,
	MeshPhysicalMaterial,
	SphereGeometry,
	TorusGeometry,
} from "three";
import {
	canvas2d,
	colorTexture,
	noise,
	normalFromHeight,
} from "./item-art-stage.js";

/** Paddle radius and thickness, and the length of the handle. */
const DISC = { depth: 0.12, r: 0.62 };
const HANDLE = 0.78;

const paint = (color, extra = {}) =>
	new MeshPhysicalMaterial({
		clearcoat: 0.3,
		clearcoatRoughness: 0.5,
		color,
		roughness: 0.6,
		...extra,
	});

/** Plain wood: long grain lines along the texture's height. */
function woodTextures() {
	const [color, c] = canvas2d(512, 512);
	const [height, hc] = canvas2d(512, 512);
	c.fillStyle = "#b07a42";
	c.fillRect(0, 0, 512, 512);
	hc.fillStyle = "#808080";
	hc.fillRect(0, 0, 512, 512);
	const rand = noise(4111);
	for (let i = 0; i < 160; i += 1) {
		const x = rand() * 512;
		const w = 1 + rand() * 4;
		c.fillStyle = `rgba(${70 + rand() * 40}, ${40 + rand() * 25}, 18, ${0.1 + rand() * 0.2})`;
		c.fillRect(x, 0, w, 512);
		hc.fillStyle = "rgba(50, 50, 50, 0.25)";
		hc.fillRect(x, 0, w, 512);
	}
	return { map: colorTexture(color), normalMap: normalFromHeight(height, 2) };
}

/** An arrow on the paddle's face, pointing up (dir -1) or down (dir 1). */
function arrow(c, x, y, dir, color) {
	c.fillStyle = color;
	c.beginPath();
	c.moveTo(x, y + dir * 84);
	c.lineTo(x - 88, y);
	c.lineTo(x - 36, y);
	c.lineTo(x - 36, y - dir * 76);
	c.lineTo(x + 36, y - dir * 76);
	c.lineTo(x + 36, y);
	c.lineTo(x + 88, y);
	c.closePath();
	c.fill();
}

/** The painted face: the two words, an arrow above and one below, light wear. */
function faceTexture(font) {
	const [canvas, c] = canvas2d(1024, 1024);
	c.fillStyle = "#ecdcb4";
	c.fillRect(0, 0, 1024, 1024);
	c.fillStyle = "#3a2c22";
	c.textAlign = "center";
	c.textBaseline = "middle";
	c.font = `200px ${font || "monospace"}`;
	c.fillText("SIMON", 512, 420, 760);
	c.fillText("SAYS", 512, 620, 700);
	arrow(c, 512, 210, -1, "#b8383b");
	arrow(c, 512, 820, 1, "#5885a2");
	const rand = noise(1245);
	for (let i = 0; i < 260; i += 1) {
		c.fillStyle = `rgba(120, 85, 45, ${0.05 + rand() * 0.12})`;
		c.beginPath();
		c.arc(rand() * 1024, rand() * 1024, 2 + rand() * 7, 0, Math.PI * 2);
		c.fill();
	}
	return colorTexture(canvas);
}

function buildPaddle(font) {
	const paddle = new Group();
	const disc = new Mesh(
		new CylinderGeometry(DISC.r, DISC.r, DISC.depth, 96),
		paint(0xff_ff_ff, woodTextures())
	);
	disc.rotation.x = Math.PI / 2;
	paddle.add(disc);
	const face = new Mesh(
		new CircleGeometry(DISC.r, 96),
		paint(0xff_ff_ff, { map: faceTexture(font) })
	);
	face.position.z = DISC.depth / 2 + 0.002;
	paddle.add(face);
	const rim = new Mesh(
		new TorusGeometry(DISC.r, 0.07, 24, 120),
		paint(0xb8_38_3b, { clearcoat: 0.6, roughness: 0.4 })
	);
	rim.scale.z = 1.3;
	paddle.add(rim);
	return paddle;
}

function buildHandle() {
	const handle = new Group();
	const wood = paint(0xff_ff_ff, woodTextures());
	const stick = new Mesh(new CylinderGeometry(0.075, 0.09, HANDLE, 40), wood);
	stick.position.y = -DISC.r - HANDLE / 2;
	handle.add(stick);
	const knob = new Mesh(new SphereGeometry(0.12, 40, 28), wood);
	knob.scale.y = 0.7;
	knob.position.y = -DISC.r - HANDLE;
	handle.add(knob);
	// The cord: rings close together round the lower half.
	const cord = paint(0x58_85_a2, { clearcoat: 0.1, roughness: 0.8 });
	for (let i = 0; i < 9; i += 1) {
		const ring = new Mesh(new TorusGeometry(0.088, 0.022, 12, 48), cord);
		ring.rotation.x = Math.PI / 2;
		ring.position.y = -DISC.r - HANDLE * 0.42 - i * 0.04;
		handle.add(ring);
	}
	return handle;
}

export const simonSays = {
	build(font) {
		const item = new Group();
		item.add(buildPaddle(font), buildHandle());
		return item;
	},
	fit: 0.86,
	pose: { x: 0.1, y: -0.45, z: -0.32 },
};
