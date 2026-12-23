# Reads a TF2 model (.mdl with its .vvd vertices and .dx90.vtx triangles) into
# meshes by material, for the map's props and model entities. Every body
# part in its default choice (model 0), as the game shows it, at full detail
# and in the model's rest pose; no bones, since the backdrop never animates
# them.
#
# A static prop is lit by the map: the map compiler bakes the light on each
# of its vertices into a small file packed in the map (sp_hdr_<n>.vhv, in
# the order of the map's prop list). baked_light reads it, so a crate in a
# cave is as dark as the cave and one in the sun has its sunny side.
#
# Formats: https://developer.valvesoftware.com/wiki/MDL_(Source)

import struct

import numpy as np


def _string(data: bytes, offset: int) -> str:
    end = data.index(b"\0", offset)
    return data[offset:end].decode("latin-1")


def _read(fsys, path: str) -> bytes | None:
    try:
        file = fsys[path]
    except FileNotFoundError:
        return None
    with file.open_bin() as handle:
        return handle.read()


def load_model(fsys, path: str):
    """{'materials': [names by skin 0..n], 'meshes': [(texture index,
    positions, normals, uvs, triangles)]} or None."""
    path = path.lower().replace("\\", "/")
    base = path.removesuffix(".mdl")
    mdl = _read(fsys, base + ".mdl")
    vvd = _read(fsys, base + ".vvd")
    vtx = _read(fsys, base + ".dx90.vtx") or _read(fsys, base + ".vtx")
    if not (mdl and vvd and vtx) or mdl[:4] != b"IDST":
        return None

    # Textures, their folders and the skin table.
    tex_count, tex_offset, dir_count, dir_offset = struct.unpack_from("<4i", mdl, 204)
    skin_refs, skin_families, skin_index = struct.unpack_from("<3i", mdl, 220)
    textures = []
    for index in range(tex_count):
        start = tex_offset + index * 64
        (name_offset,) = struct.unpack_from("<i", mdl, start)
        textures.append(_string(mdl, start + name_offset).lower().replace("\\", "/"))
    folders = []
    for index in range(dir_count):
        (offset,) = struct.unpack_from("<i", mdl, dir_offset + index * 4)
        folders.append(_string(mdl, offset).lower().replace("\\", "/"))
    skins = []
    for family in range(max(1, skin_families)):
        row = struct.unpack_from(f"<{skin_refs}h", mdl, skin_index + family * skin_refs * 2) if skin_refs else ()
        skins.append(list(row) or list(range(tex_count)))

    # Vertices of the full-detail model, after the fix-up table.
    num_fixups, fixup_start, vertex_start = struct.unpack_from("<3i", vvd, 48)
    (lod0_count,) = struct.unpack_from("<i", vvd, 16)
    all_count = (len(vvd) - vertex_start) // 48
    raw = np.frombuffer(vvd, dtype=np.uint8, count=all_count * 48, offset=vertex_start).reshape(-1, 48)
    if num_fixups:
        rows = []
        for index in range(num_fixups):
            lod, source, count = struct.unpack_from("<3i", vvd, fixup_start + index * 12)
            if lod >= 0:
                rows.append(raw[source : source + count])
        raw = np.concatenate(rows) if rows else raw[:lod0_count]
    else:
        raw = raw[:lod0_count]
    floats = raw[:, 16:48].copy().view("<f4")
    positions = floats[:, 0:3].astype(np.float64)
    normals = floats[:, 3:6].astype(np.float64)
    uvs = floats[:, 6:8].astype(np.float64)

    # MDL body parts give each model's vertex start; VTX gives triangles.
    # Drawn: model 0 of each body part at full detail. The baked light files
    # list every model and every level of detail, a block of colours for
    # each strip group in this same order, so the whole list is walked and
    # `layout` notes each block: its size, and which vertices it lights
    # (None for blocks that are not drawn).
    (checksum,) = struct.unpack_from("<I", mdl, 8)
    body_count, body_offset = struct.unpack_from("<2i", mdl, 232)
    (vtx_lods,) = struct.unpack_from("<i", vtx, 16)
    vtx_body_count, vtx_body_offset = struct.unpack_from("<2i", vtx, 28)
    meshes = []
    layout = []
    for body in range(min(body_count, vtx_body_count)):
        mdl_body = body_offset + body * 16
        _name, model_count, _base, model_offset = struct.unpack_from("<4i", mdl, mdl_body)
        vtx_body = vtx_body_offset + body * 8
        vtx_model_count, vtx_model_offset = struct.unpack_from("<2i", vtx, vtx_body)
        for model_index in range(min(model_count, vtx_model_count)):
            mdl_model = mdl_body + model_offset + model_index * 148
            mesh_count, mesh_offset, _vert_count, vertex_index = struct.unpack_from("<4i", mdl, mdl_model + 72)
            model_vertex_start = vertex_index // 48
            vtx_model = vtx_body + vtx_model_offset + model_index * 8
            lod_count, lod_offset = struct.unpack_from("<2i", vtx, vtx_model)
            for lod in range(min(lod_count, max(1, vtx_lods))):
                drawn = model_index == 0 and lod == 0
                vtx_lod = vtx_model + lod_offset + lod * 12
                vtx_mesh_count, vtx_mesh_offset = struct.unpack_from("<2i", vtx, vtx_lod)
                for mesh in range(min(mesh_count, vtx_mesh_count)):
                    mdl_mesh = mdl_model + mesh_offset + mesh * 116
                    material, _model_index, _num_verts, vertex_offset = struct.unpack_from("<4i", mdl, mdl_mesh)
                    vtx_mesh = vtx_lod + vtx_mesh_offset + mesh * 9
                    group_count, group_offset = struct.unpack_from("<2i", vtx, vtx_mesh)
                    tris = []
                    for group in range(group_count):
                        vtx_group = vtx_mesh + group_offset + group * 25
                        n_verts, verts_off, n_idx, idx_off = struct.unpack_from("<4i", vtx, vtx_group)
                        if not drawn:
                            layout.append((n_verts, None))
                            continue
                        vrows = np.frombuffer(vtx, dtype=np.uint8, count=n_verts * 9, offset=vtx_group + verts_off).reshape(-1, 9)
                        orig = vrows[:, 4:6].copy().view("<u2").reshape(-1).astype(np.int64)
                        indices = np.frombuffer(vtx, dtype="<u2", count=n_idx, offset=vtx_group + idx_off).astype(np.int64)
                        lit = orig + model_vertex_start + vertex_offset
                        layout.append((n_verts, lit))
                        tris.append(lit[indices])
                    if tris:
                        meshes.append((material, np.concatenate(tris).reshape(-1, 3)))

    if not meshes:
        return None
    return {
        "checksum": checksum,
        "layout": layout,
        "folders": folders,
        "textures": textures,
        "skins": skins,
        "positions": positions,
        "normals": normals,
        "uvs": uvs,
        "meshes": meshes,
    }


def material_names(model, skin: int, library) -> list:
    """The material path for each texture slot of a skin, as the game finds
    it: the first model folder that has the material."""
    row = model["skins"][skin if 0 <= skin < len(model["skins"]) else 0]
    names = []
    for slot in range(len(model["textures"])):
        texture = model["textures"][row[slot] if slot < len(row) else slot]
        found = None
        for folder in model["folders"] or [""]:
            candidate = (folder + texture).strip("/")
            if library.material_exists(candidate):
                found = candidate
                break
        names.append(found)
    return names


def baked_light(model, data: bytes | None) -> np.ndarray | None:
    """The light the map compiler baked on a static prop's vertices: linear
    RGB (n, 3) for the model's vertices, from the prop's .vhv file. None
    when the file is missing or was made for another version of the model
    (the game then lights the prop as it lights a moving model).

    The file: a header (version 2, the model's checksum, ..., the count of
    blocks at 20), 28 bytes for each block (level of detail, vertex count,
    offset of its colours), then 4 bytes for each vertex: blue, green, red,
    alpha, the light as half its gamma 2.2 value so it holds up to 2."""
    if not data or len(data) < 40:
        return None
    version, checksum, _flags, size, _total, blocks = struct.unpack_from("<iIIIIi", data, 0)
    layout = model["layout"]
    if version != 2 or size != 4 or checksum != model["checksum"] or blocks != len(layout):
        return None
    light = np.full((model["positions"].shape[0], 3), np.nan)
    for block, (count, lit) in enumerate(layout):
        _lod, vertices, offset = struct.unpack_from("<3I", data, 40 + block * 28)
        if vertices != count or offset + count * 4 > len(data):
            return None
        if lit is None or not count:
            continue
        raw = np.frombuffer(data, dtype=np.uint8, count=count * 4, offset=offset).reshape(-1, 4)
        light[lit] = np.power(raw[:, [2, 1, 0]].astype(np.float64) * (2.0 / 255.0), 2.2)
    missing = np.isnan(light[:, 0])
    if missing.all():
        return None
    light[missing] = light[~missing].mean(axis=0)
    return light
