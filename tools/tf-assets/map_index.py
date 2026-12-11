"""The maps' bookkeeping, without Blender: what a GLB holds (triangles,
textures), the per-map record in <out>/maps/manifest.json, and the stage's
<out>/maps/index.json made from every map that is there. Used by maps.py.

index.json (version 1):

  {"version": 1, "maps": [{
    "id": "ctf_2fort", "name": "2Fort", "file": "ctf_2fort.glb", "bytes": 12345678,
    "unit": 0.0254,
    "sky": {"faces": ["sky/sky_tf2_04_px.webp", ..._nx, _py, _ny, _pz, _nz]} | null,
    "ambient": "#c8cae6",
    "sun": {"color": "#d8cfc2", "direction": [x, y, z]},
    "light": {"atlas": "light/ctf_2fort.png", "probes": "light/ctf_2fort.json"},
    "spots": [{"id": "red-spawn", "name": "RED spawn", "position": [x, y, z], "facing": 0.0}]}]}
"""

import json
import os
import struct

INDEX_VERSION = 1
# Fields of a manifest record that go into index.json, in this order.
INDEX_FIELDS = ("id", "name", "file", "bytes", "unit", "sky", "ambient", "sun", "spots")
# Fields only maps written since TF2's baked light came in have.
OPTIONAL_FIELDS = ("light",)
_TRIANGLES = 4


def glb_json(path):
    """The JSON chunk of a GLB."""
    with open(path, "rb") as handle:
        magic, _version, _length = struct.unpack("<4sII", handle.read(12))
        if magic != b"glTF":
            raise ValueError(f"not a GLB: {path}")
        size, kind = struct.unpack("<I4s", handle.read(8))
        if kind != b"JSON":
            raise ValueError(f"no JSON chunk first: {path}")
        return json.loads(handle.read(size))


def _mesh_triangles(gltf, mesh):
    total = 0
    for primitive in mesh.get("primitives", []):
        if primitive.get("mode", _TRIANGLES) != _TRIANGLES:
            continue
        accessor = primitive.get("indices")
        if accessor is None:
            accessor = primitive.get("attributes", {}).get("POSITION")
        if accessor is not None:
            total += gltf["accessors"][accessor]["count"] // 3
    return total


def _instances(gltf, node):
    """How many copies a node draws: EXT_mesh_gpu_instancing's count, or 1."""
    attributes = node.get("extensions", {}).get("EXT_mesh_gpu_instancing", {}).get("attributes", {})
    for accessor in attributes.values():
        return gltf["accessors"][accessor]["count"]
    return 1


def glb_stats(path):
    """Triangles drawn (each instance counted) and textures of a GLB."""
    gltf = glb_json(path)
    nodes, meshes = gltf.get("nodes", []), gltf.get("meshes", [])
    scene = gltf.get("scenes", [{}])[gltf.get("scene", 0)]
    triangles, todo = 0, list(scene.get("nodes", []))
    while todo:
        node = nodes[todo.pop()]
        if "mesh" in node:
            triangles += _mesh_triangles(gltf, meshes[node["mesh"]]) * _instances(gltf, node)
        todo.extend(node.get("children", []))
    return {"textures": len(gltf.get("textures", [])), "triangles": triangles}


def read_manifest(path):
    """{"maps": {id: record}, "failed": {id: why}}; a failed run leaves the
    map's last good record (and GLB) in place."""
    try:
        with open(path, encoding="utf-8") as handle:
            data = json.load(handle)
    except (OSError, ValueError):
        data = {}
    data = data if isinstance(data, dict) else {}
    return {"failed": dict(data.get("failed", {})), "maps": dict(data.get("maps", {}))}


def write_json(path, data):
    """Writes through a temporary file, so a reader never sees half a file."""
    temporary = path + ".tmp"
    with open(temporary, "w", encoding="utf-8") as handle:
        json.dump(data, handle, indent="\t")
    os.replace(temporary, path)


def written_for(record, digest, folder):
    """True when a map's record and GLB are on disk for exactly these inputs."""
    return (
        bool(record)
        and record.get("inputs") == digest
        and os.path.exists(os.path.join(folder, record.get("file", "")))
    )


def build_index(records, order, folder):
    """index.json's content from the manifest's records: every map with a
    GLB in `folder`, in list order (`order`: map ids), then any other maps
    written earlier, by id."""
    ranked = {ident: n for n, ident in enumerate(order)}
    present = [
        record
        for record in records.values()
        if record.get("file") and os.path.exists(os.path.join(folder, record["file"]))
    ]
    present.sort(key=lambda record: (ranked.get(record["id"], len(ranked)), record["id"]))
    maps = [
        {key: record[key] for key in INDEX_FIELDS} | {key: record[key] for key in OPTIONAL_FIELDS if record.get(key)}
        for record in present
    ]
    return {"maps": maps, "version": INDEX_VERSION}
