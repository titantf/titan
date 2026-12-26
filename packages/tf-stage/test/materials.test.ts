import { describe, expect, test } from "bun:test";
// biome-ignore lint/performance/noNamespaceImport: the material helpers take the three.js namespace itself, as the browser's kit is
import * as THREE from "three";

import {
	cloneSurface,
	halfLambert,
	paintItem,
	surfaceLight,
	tameMetal,
	tfSurface,
} from "../src/materials";

const LIGHT_PARS = "#include <lights_physical_pars_fragment>";
const WRAPPED = "#define RE_Direct RE_Direct_HalfLambert";
const RE_DIRECT = /#define RE_Direct\s+RE_Direct_Physical\b/;
const SHADER = `#include <map_fragment>\n${LIGHT_PARS}`;

/** The fragment shader a material compiles from SHADER. */
function compiled(material: THREE.Material): string {
	const shader = { fragmentShader: SHADER, uniforms: {}, vertexShader: "" };
	material.onBeforeCompile(
		shader as unknown as THREE.WebGLProgramParametersWithUniforms,
		{} as THREE.WebGLRenderer
	);
	return shader.fragmentShader;
}

const times = (text: string, part: string) => text.split(part).length - 1;

function meshOf(userData: Record<string, unknown> = {}) {
	const material = new THREE.MeshStandardMaterial({
		metalness: 1,
		roughness: 0.1,
	});
	Object.assign(material.userData, userData);
	return { material, mesh: new THREE.Mesh(undefined, material) };
}

describe("halfLambert", () => {
	test("goes in where three keeps the light, by the names it uses", () => {
		// A new three that renames these would leave the shader not compiling.
		const pars = THREE.ShaderChunk.lights_physical_pars_fragment;
		expect(pars).toMatch(RE_DIRECT);
		expect(pars).toContain("BRDF_Lambert( material.diffuseContribution )");
		expect(THREE.ShaderLib.standard.fragmentShader).toContain(LIGHT_PARS);
	});

	test("is added once, however often a shared material is asked", () => {
		const { material } = meshOf();
		const plain = material.customProgramCacheKey();
		halfLambert(material);
		const key = material.customProgramCacheKey();
		halfLambert(material);
		expect(times(compiled(material), WRAPPED)).toBe(1);
		expect(material.customProgramCacheKey()).toBe(key);
		expect(key).not.toBe(plain);
	});

	test("shows the share of the light its renderer sets, 1 until then", () => {
		const lightEnd = "#include <aomap_fragment>";
		expect(THREE.ShaderLib.standard.fragmentShader).toContain(lightEnd);
		const { material } = meshOf();
		halfLambert(material);
		const renderer = {} as THREE.WebGLRenderer;
		const shader = {
			fragmentShader: lightEnd,
			uniforms: {} as Record<string, THREE.IUniform>,
			vertexShader: "",
		};
		material.onBeforeCompile(
			shader as unknown as THREE.WebGLProgramParametersWithUniforms,
			renderer
		);
		expect(times(shader.fragmentShader, "*= surfaceLight;")).toBe(4);
		expect(shader.uniforms.surfaceLight?.value).toBe(1);
		surfaceLight(renderer).value = 0.5;
		expect(shader.uniforms.surfaceLight?.value).toBe(0.5);
		expect(surfaceLight({} as THREE.WebGLRenderer).value).toBe(1);
	});

	test("leaves a material without that light alone", () => {
		const flat = new THREE.MeshBasicMaterial();
		halfLambert(flat);
		expect(compiled(flat)).toBe(SHADER);
	});

	test("a clone is lit again, and a copy with its shader is not", () => {
		const { material } = meshOf();
		halfLambert(material);
		const clone = material.clone();
		expect(compiled(clone)).toBe(SHADER);
		halfLambert(clone);
		expect(times(compiled(clone), WRAPPED)).toBe(1);
		const copy = cloneSurface(material);
		halfLambert(copy);
		expect(times(compiled(copy), WRAPPED)).toBe(1);
	});
});

describe("an item's surface", () => {
	test("keeps its paint under the light, and each paint its own shader", () => {
		const red = meshOf({ rn_mask: true });
		const blu = meshOf({ rn_mask: true });
		paintItem(THREE, red.mesh, 0xb8_38_3b);
		paintItem(THREE, blu.mesh, 0x58_85_a2);
		tameMetal(red.mesh);
		tameMetal(blu.mesh);
		const shader = compiled(red.material);
		expect(shader).toContain("paintTint");
		expect(times(shader, WRAPPED)).toBe(1);
		expect(red.material.customProgramCacheKey()).not.toBe(
			blu.material.customProgramCacheKey()
		);
	});

	test("painted again, it is lit again", () => {
		const { material, mesh } = meshOf({ rn_mask: true });
		paintItem(THREE, mesh, 0xb8_38_3b);
		tameMetal(mesh);
		paintItem(THREE, mesh, 0x58_85_a2);
		tameMetal(mesh);
		expect(times(compiled(material), WRAPPED)).toBe(1);
	});

	test("one TF2 tints all over is painted all over, one it does not is not", () => {
		const tinted = meshOf({ rn_tint: "#63453d" });
		paintItem(THREE, tinted.mesh, 0xff_69_b4);
		expect(tinted.material.color.getHex()).toBe(0xff_69_b4);
		const plain = meshOf();
		paintItem(THREE, plain.mesh, 0xff_69_b4);
		expect(plain.material.color.getHex()).toBe(0xff_ff_ff);
	});

	test("only a blended one lets what is behind it show", () => {
		const depth = (userData: Record<string, unknown>) => {
			const { material } = meshOf(userData);
			// As the GLB loader leaves a file that says "blend".
			material.transparent = true;
			material.depthWrite = false;
			tfSurface(THREE, material);
			return [material.transparent, material.depthWrite];
		};
		expect(depth({ rn_alpha: "test" })).toEqual([false, true]);
		expect(depth({})).toEqual([false, true]);
		expect(depth({ rn_alpha: "blend" })).toEqual([true, false]);
	});

	test("tfSurface tints a masked one through its alpha, not all over", () => {
		const masked = meshOf({ rn_mask: true, rn_tint: "#ff0000" }).material;
		tfSurface(THREE, masked);
		expect(masked.color.getHex()).toBe(0xff_ff_ff);
		expect(compiled(masked)).toContain("paintTint");
		const plain = meshOf({ rn_tint: "#ff0000" }).material;
		tfSurface(THREE, plain);
		expect(plain.color.getHex()).toBe(0xff_00_00);
		expect(plain.metalness).toBeCloseTo(0.15);
		expect(plain.roughness).toBeCloseTo(0.55);
	});
});
