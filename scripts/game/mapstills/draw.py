# Draws a map (scene.py) from a camera with OpenGL: texture times baked light
# at the exposure the game would pick, cut off at white. Works on a machine
# without a graphics card (Mesa's llvmpipe over EGL).

import math

import moderngl
import numpy as np

from .scene import LIGHTMAP, TURN, UNLIT, Camera, Scene
from .world import SCALE, to_scene

SRGB8_ALPHA8 = 0x8C43
NEAR, FAR = 0.08, 8000.0
# The game's auto exposure: the brightest 2% of the view goes to 0.6 of
# white, and the view as a whole is never darker than 0.03.
BRIGHT_PART, BRIGHT_TO, MEAN_TO = 98, 0.6, 0.03

VERTEX_SHADER = """
#version 330
uniform mat4 view; uniform vec3 eye;
in vec3 place; in vec2 uv; in vec2 uv_light; in vec3 light; in float blend;
out vec2 v_uv; out vec2 v_uv_light; out vec3 v_light; out float v_blend; out vec3 v_from;
void main() {
  v_uv = uv; v_uv_light = uv_light; v_light = light; v_blend = blend; v_from = place - eye;
  gl_Position = view * vec4(place, 1.0);
}
"""
FRAGMENT_SHADER = """
#version 330
uniform sampler2D picture; uniform sampler2D second; uniform sampler2D baked;
uniform int mode; uniform int alpha_mode; uniform bool two; uniform bool glow; uniform bool additive; uniform bool water;
uniform bool missing; uniform bool in_sky; uniform vec3 tint; uniform float exposure;
uniform vec3 fog_color; uniform vec3 fog; uniform vec3 horizon; uniform int show;
in vec2 v_uv; in vec2 v_uv_light; in vec3 v_light; in float v_blend; in vec3 v_from;
out vec4 color;
void main() {
  vec4 texel = texture(picture, v_uv);
  if (alpha_mode == 1 && texel.a < 0.5) discard;
  if (two) texel = mix(texel, texture(second, v_uv), clamp(v_blend, 0.0, 1.0));
  float far = length(v_from);
  if (show == 1) { color = vec4(missing ? 1.0 : 0.0, in_sky ? 1.0 : 0.0, mode == 0 && gl_FrontFacing ? 1.0 : 0.0, far); return; }
  vec3 lit = vec3(1.0); float gain = 1.0;
  if (mode == 0) { lit = texture(baked, v_uv_light).rgb; gain = exposure; }
  if (mode == 1) { lit = v_light; gain = exposure; }
  if (glow) lit = mix(lit, vec3(1.0), texel.a);
  vec3 seen = texel.rgb * tint * lit;
  if (show == 2) { color = vec4(seen, mode == 2 ? 0.0 : 1.0); return; }
  seen = min(seen * gain, vec3(1.0));
  float alpha = alpha_mode == 2 ? texel.a : 1.0;
  if (water) {
    float facing = abs(normalize(v_from).y);
    seen = mix(seen, horizon, 0.04 + 0.7 * pow(1.0 - facing, 4.0));
  }
  // The game squares it, so the middle distance stays clear.
  float amount = min(clamp((far - fog.x) / (fog.y - fog.x), 0.0, 1.0), fog.z);
  amount *= amount;
  seen = additive ? seen * (1.0 - amount) : mix(seen, fog_color, amount);
  color = vec4(additive ? seen * alpha : seen, alpha);
}
"""
SKY_FRAGMENT = """
#version 330
uniform sampler2D picture; uniform int show; uniform float stretch;
in vec2 v_uv; in vec2 v_uv_light; in vec3 v_light; in float v_blend; in vec3 v_from;
out vec4 color;
void main() {
  if (show == 1) { color = vec4(0.0, 1.0, 0.0, 1000.0); return; }
  if (show == 2) { color = vec4(0.0); return; }
  color = vec4(texture(picture, vec2(v_uv.x, min(v_uv.y * stretch, 0.998))).rgb, 1.0);
}
"""
# Puts the depth back to "nothing drawn yet" over the whole view.
FAR_VERTEX = """
#version 330
void main() { gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4.0 - 1.0, 1.0, 1.0); }
"""
FAR_FRAGMENT = """
#version 330
out vec4 color;
void main() { color = vec4(0.0); }
"""
FORMAT = "3f 2f 2f 3f 1f"
NAMES = ("place", "uv", "uv_light", "light", "blend")
SKY_CORNERS = {
    "rt": [(1, 1, 1), (1, -1, 1), (1, -1, -1), (1, 1, -1)],
    "lf": [(-1, -1, 1), (-1, 1, 1), (-1, 1, -1), (-1, -1, -1)],
    "bk": [(-1, 1, 1), (1, 1, 1), (1, 1, -1), (-1, 1, -1)],
    "ft": [(1, -1, 1), (-1, -1, 1), (-1, -1, -1), (1, -1, -1)],
    "up": [(-1, 1, 1), (-1, -1, 1), (1, -1, 1), (1, 1, 1)],
    "dn": [(1, 1, -1), (1, -1, -1), (-1, -1, -1), (-1, 1, -1)],
}


def linear(srgb):
    srgb = np.asarray(srgb, dtype=np.float64)
    return np.where(srgb <= 0.04045, srgb / 12.92, ((srgb + 0.055) / 1.055) ** 2.4)


def to_srgb(light: np.ndarray) -> np.ndarray:
    light = np.clip(light, 0.0, 1.0)
    return np.where(light <= 0.0031308, light * 12.92, 1.055 * np.power(light, 1 / 2.4) - 0.055)


def view_matrix(camera: Camera, aspect: float, eye: np.ndarray) -> np.ndarray:
    forward = TURN @ camera.forward
    side = np.cross(forward, [0.0, 1.0, 0.0])
    side /= max(np.linalg.norm(side), 1e-6)
    up = np.cross(side, forward)
    look = np.eye(4)
    look[0, :3], look[1, :3], look[2, :3] = side, up, -forward
    look[:3, 3] = -look[:3, :3] @ eye
    # A map's fov is for a 4:3 screen; wider ones see more at the sides.
    tall = math.tan(math.radians(camera.fov) / 2) * 0.75
    lens = np.zeros((4, 4))
    lens[0, 0], lens[1, 1] = 1 / (tall * aspect), 1 / tall
    lens[2, 2], lens[2, 3] = -(FAR + NEAR) / (FAR - NEAR), -2 * FAR * NEAR / (FAR - NEAR)
    lens[3, 2] = -1
    return lens @ look


class Drawing:
    def __init__(self, scene: Scene):
        self.scene = scene
        self.ctx = moderngl.create_context(standalone=True, backend="egl")
        self.program = self.ctx.program(vertex_shader=VERTEX_SHADER, fragment_shader=FRAGMENT_SHADER)
        self.sky_program = self.ctx.program(vertex_shader=VERTEX_SHADER, fragment_shader=SKY_FRAGMENT)
        self.far = self.ctx.vertex_array(self.ctx.program(vertex_shader=FAR_VERTEX, fragment_shader=FAR_FRAGMENT), [])
        height, width = scene.atlas.shape[:2]
        self.baked = self.ctx.texture((width, height), 3, scene.atlas.astype(np.float16).tobytes(), dtype="f2",
                                      alignment=1)
        self.baked.filter = (moderngl.LINEAR, moderngl.LINEAR)
        self.pictures: dict[int, moderngl.Texture] = {}
        self.parts = []
        for (in_sky, mode, _name), part in scene.parts.items():
            rows = self.ctx.buffer(np.concatenate(part.rows).tobytes())
            index = self.ctx.buffer(np.concatenate(part.indices).tobytes())
            array = self.ctx.vertex_array(self.program, [(rows, FORMAT, *NAMES)], index, index_element_size=4,
                                          skip_errors=True)
            self.parts.append((in_sky, mode, part.material, array))
        scene.parts.clear()
        self.sky = []
        for side, image in scene.sky.items():
            quad = np.array(SKY_CORNERS[side], dtype=np.float64) @ TURN.T
            row = np.zeros((4, 11), dtype=np.float32)
            row[:, 0:3] = quad
            row[:, 3:5] = [(0, 0), (1, 0), (1, 1), (0, 1)]
            index = self.ctx.buffer(np.array([0, 1, 2, 0, 2, 3], dtype=np.uint32).tobytes())
            array = self.ctx.vertex_array(self.sky_program, [(self.ctx.buffer(row.tobytes()), FORMAT, *NAMES)], index,
                                          index_element_size=4, skip_errors=True)
            texture = self.picture(image)
            texture.repeat_x = texture.repeat_y = False
            stretch = image.shape[1] / image.shape[0] if side not in ("up", "dn") else 1.0
            self.sky.append((array, texture, max(1.0, stretch)))
        sides = [linear(i[: max(1, i.shape[0] // 2), :, :3] / 255.0).mean(axis=(0, 1)) for s, i in scene.sky.items()
                 if s not in ("up", "dn")]
        self.horizon = np.mean(sides, axis=0) if sides else np.array([0.3, 0.35, 0.4])
        self.targets: dict[tuple, tuple] = {}

    def picture(self, image: np.ndarray) -> moderngl.Texture:
        key = id(image)
        if key not in self.pictures:
            image = np.ascontiguousarray(image)
            texture = self.ctx.texture((image.shape[1], image.shape[0]), 4, image.tobytes(),
                                       internal_format=SRGB8_ALPHA8)
            texture.build_mipmaps()
            texture.filter = (moderngl.LINEAR_MIPMAP_LINEAR, moderngl.LINEAR)
            texture.anisotropy = 8.0
            self.pictures[key] = texture
        return self.pictures[key]

    def target(self, size: tuple, samples: int):
        key = (*size, samples)
        if key not in self.targets:
            drawn = self.ctx.framebuffer([self.ctx.renderbuffer(size, 4, samples=samples, dtype="f4")],
                                         self.ctx.depth_renderbuffer(size, samples=samples))
            flat = self.ctx.framebuffer([self.ctx.renderbuffer(size, 4, dtype="f4")])
            self.targets[key] = (drawn, flat)
        return self.targets[key]

    def frame(self, camera: Camera, size: tuple, show=0, exposure=1.0, samples=0) -> np.ndarray:
        """One view as (h, w, 4) floats. show: 0 the picture in linear light,
        1 what is where (no texture, sky, a wall seen from behind, distance), 2 the map's own
        light before exposure (alpha 1 where the map lights it)."""
        drawn, flat = self.target(size, samples)
        drawn.use()
        ctx = self.ctx
        ctx.enable_only(moderngl.DEPTH_TEST)
        drawn.depth_mask = True
        drawn.clear(0.0, 0.0, 0.0, 0.0, depth=1.0)
        eye = to_scene(camera.origin)
        aspect = size[0] / size[1]
        matrix = view_matrix(camera, aspect, eye).T.astype("f4").tobytes()
        around = Camera(np.zeros(3), camera.forward, camera.fov, "")
        self._set(self.sky_program, view=view_matrix(around, aspect, np.zeros(3)).T.astype("f4").tobytes(),
                  eye=(0, 0, 0), show=show)
        ctx.disable(moderngl.DEPTH_TEST)
        for array, texture, stretch in self.sky:
            texture.use(0)
            self._set(self.sky_program, stretch=stretch)
            array.render()
        ctx.enable(moderngl.DEPTH_TEST)
        self._set(self.program, view=matrix, eye=tuple(eye), show=show, exposure=exposure, picture=0, second=1,
                  baked=2, horizon=tuple(self.horizon))
        self.baked.use(2)
        for in_sky in (True, False):
            fog = self.scene.sky_fog if in_sky else self.scene.fog
            color = tuple(linear(fog["color"])) if fog else (0, 0, 0)
            self._set(self.program, in_sky=in_sky, fog_color=color,
                      fog=(fog["start"], fog["end"], fog["most"]) if fog else (0, 1, 0))
            self._pass(drawn, in_sky, show)
            # The map always stands in front of its skybox.
            if in_sky:
                self._forget_depth(drawn)
        if samples:
            ctx.copy_framebuffer(flat, drawn)
        data = (flat if samples else drawn).read(components=4, dtype="f4")
        return np.frombuffer(data, dtype=np.float32).reshape(size[1], size[0], 4)[::-1]

    def _forget_depth(self, target):
        target.color_mask = (False, False, False, False)
        target.use()
        self.ctx.depth_func = "1"
        self.far.render(vertices=3)
        self.ctx.depth_func = "<"
        target.color_mask = (True, True, True, True)
        target.use()

    def _pass(self, target, in_sky: bool, show: int):
        ctx = self.ctx
        for blended in (False, True):
            if blended and show:
                break
            target.depth_mask = not blended
            target.use()
            if blended:
                ctx.enable(moderngl.BLEND)
            for of_sky, mode, material, array in self.parts:
                if of_sky != in_sky or (material.alpha == "BLEND") != blended:
                    continue
                if material.additive:
                    ctx.blend_func = moderngl.ONE, moderngl.ONE
                else:
                    ctx.blend_func = moderngl.SRC_ALPHA, moderngl.ONE_MINUS_SRC_ALPHA
                self.picture(material.image).use(0)
                if material.blend is not None:
                    self.picture(material.blend).use(1)
                self._set(self.program, mode=mode, alpha_mode={"OPAQUE": 0, "MASK": 1, "BLEND": 2}[material.alpha],
                          two=material.blend is not None and mode == LIGHTMAP, glow=material.glow,
                          additive=material.additive, water=material.water, missing=material.missing,
                          tint=material.tint)
                array.render()
            ctx.disable(moderngl.BLEND)
        target.depth_mask = True
        target.use()

    @staticmethod
    def _set(program, **values):
        for name, value in values.items():
            if name in program:
                if isinstance(value, bytes):
                    program[name].write(value)
                else:
                    program[name].value = value

    def meter(self, camera: Camera) -> float:
        """The exposure the game's eye would settle on for this view."""
        low, high = self.scene.exposure
        seen = self.frame(camera, (96, 54), show=2)
        lit = seen[seen[..., 3] > 0.5][:, :3]
        if len(lit) < 0.05 * 96 * 54:
            return min(max(1.0, low), high)
        bright = lit @ np.array([0.2126, 0.7152, 0.0722])
        wanted = max(BRIGHT_TO / max(np.percentile(bright, BRIGHT_PART), 1e-4), MEAN_TO / max(bright.mean(), 1e-4))
        return min(max(wanted, low), high)

    def still(self, camera: Camera, size=(2560, 1440), samples=4) -> np.ndarray:
        """The view as the game shows it, (h, w, 3) uint8."""
        light = self.frame(camera, size, exposure=self.meter(camera), samples=samples)
        return (to_srgb(light[..., :3]) * 255 + 0.5).astype(np.uint8)
