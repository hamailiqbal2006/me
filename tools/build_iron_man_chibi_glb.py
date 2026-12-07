"""
ME. Phase 02.2A.1 — Offline Stylized Chibi Collectible Mesh Compiler (v2)
---------------------------------------------------------------------------
Authoritative in-repo geometry & skeletal GLB builder generating a sculpted,
Catmull-Clark subdivided, rigged, skin-weighted binary glTF 2.0 (.glb) asset
for Iron Man (Mark-style chibi collectible, ~2.35 heads height).

Key artistic & technical corrections in v2:
- True linear-space glTF PBR colors (deep crimson `#A8121B` -> linear `[0.40, 0.006, 0.012]`,
  rich warm gold `#F2B429` -> linear `[0.89, 0.46, 0.022]`, crisp ice-cyan glow).
- Solid nested Warm Gold Faceplate cleanly proud of flattened anterior crimson helmet dome
  so zero red geometry pokes through cheeks/forehead/nose.
- Signed-volume manifold verification on every single plate & bevel mesh (zero flipped backfaces).
- Crisp multi-ring beveled circular Arc Reactor with inner cyan core & radial detail bars.
- Oversized cleanly joined 5-finger hands (left clenched fist, right open repulsor blast hand).
- Chunky heroic chibi legs, knee guards & flared armored boots firmly grounded at y = 0.0.
"""

from __future__ import annotations

import json
import math
import os
import struct
from collections import defaultdict
from dataclasses import dataclass
from typing import Dict, List, Optional, Sequence, Set, Tuple

import numpy as np


def _edge_key(a: int, b: int) -> Tuple[int, int]:
    return (a, b) if a < b else (b, a)


def subdivide_catmull_clark(
    verts: np.ndarray,
    faces: Sequence[Sequence[int]],
    iterations: int = 2,
    crease_edges: Optional[Set[Tuple[int, int]]] = None,
) -> Tuple[np.ndarray, List[List[int]]]:
    curr_verts = verts.astype(np.float64).copy()
    curr_faces = [list(f) for f in faces]
    creases: Set[Tuple[int, int]] = set(crease_edges or ())

    for _ in range(iterations):
        num_v = len(curr_verts)
        num_f = len(curr_faces)

        face_points = np.zeros((num_f, 3), dtype=np.float64)
        for fi, f in enumerate(curr_faces):
            face_points[fi] = curr_verts[f].mean(axis=0)

        edge_to_faces: Dict[Tuple[int, int], List[int]] = defaultdict(list)
        vert_to_faces: Dict[int, List[int]] = defaultdict(list)
        vert_to_edges: Dict[int, Set[Tuple[int, int]]] = defaultdict(set)

        for fi, f in enumerate(curr_faces):
            n = len(f)
            for i in range(n):
                a, b = f[i], f[(i + 1) % n]
                ek = _edge_key(a, b)
                edge_to_faces[ek].append(fi)
                vert_to_faces[a].append(fi)
                vert_to_edges[a].add(ek)
                vert_to_edges[b].add(ek)

        edge_point_idx: Dict[Tuple[int, int], int] = {}
        edge_points_list: List[np.ndarray] = []
        next_creases: Set[Tuple[int, int]] = set()

        for ek, adj_f in edge_to_faces.items():
            a, b = ek
            idx = num_v + num_f + len(edge_points_list)
            edge_point_idx[ek] = idx
            if ek in creases or len(adj_f) != 2:
                ep = 0.5 * (curr_verts[a] + curr_verts[b])
                if ek in creases:
                    next_creases.add(_edge_key(a, idx))
                    next_creases.add(_edge_key(b, idx))
            else:
                ep = 0.25 * (
                    curr_verts[a]
                    + curr_verts[b]
                    + face_points[adj_f[0]]
                    + face_points[adj_f[1]]
                )
            edge_points_list.append(ep)

        new_orig = np.zeros((num_v, 3), dtype=np.float64)
        for vi in range(num_v):
            adj_edges = vert_to_edges[vi]
            adj_f = vert_to_faces[vi]
            sharp_neighbors = []
            for ek in adj_edges:
                if ek in creases or len(edge_to_faces[ek]) != 2:
                    other = ek[1] if ek[0] == vi else ek[0]
                    sharp_neighbors.append(curr_verts[other])

            if len(sharp_neighbors) >= 3:
                new_orig[vi] = curr_verts[vi]
            elif len(sharp_neighbors) == 2:
                new_orig[vi] = 0.75 * curr_verts[vi] + 0.125 * (
                    sharp_neighbors[0] + sharp_neighbors[1]
                )
            else:
                n = len(adj_f)
                if n == 0:
                    new_orig[vi] = curr_verts[vi]
                else:
                    avg_f = face_points[adj_f].mean(axis=0)
                    mids = [
                        0.5 * (curr_verts[ek[0]] + curr_verts[ek[1]])
                        for ek in adj_edges
                    ]
                    avg_r = np.mean(mids, axis=0)
                    new_orig[vi] = (avg_f + 2.0 * avg_r + (n - 3.0) * curr_verts[vi]) / n

        edge_points_arr = (
            np.array(edge_points_list, dtype=np.float64)
            if edge_points_list
            else np.zeros((0, 3), dtype=np.float64)
        )
        curr_verts = np.vstack([new_orig, face_points, edge_points_arr])

        new_faces: List[List[int]] = []
        for fi, f in enumerate(curr_faces):
            fp_idx = num_v + fi
            n = len(f)
            for i in range(n):
                v = f[i]
                v_next = f[(i + 1) % n]
                v_prev = f[(i - 1) % n]
                e_next = edge_point_idx[_edge_key(v, v_next)]
                e_prev = edge_point_idx[_edge_key(v_prev, v)]
                new_faces.append([v, e_next, fp_idx, e_prev])

        curr_faces = new_faces
        creases = next_creases

    return curr_verts, curr_faces


def quads_to_outward_tris(
    verts: np.ndarray,
    faces: Sequence[Sequence[int]],
) -> Tuple[np.ndarray, np.ndarray, np.ndarray]:
    def _build(flip: bool):
        tris: List[Tuple[int, int, int]] = []
        for f in faces:
            if len(f) == 3:
                tris.append((f[0], f[2], f[1]) if flip else (f[0], f[1], f[2]))
            elif len(f) == 4:
                if flip:
                    tris.append((f[0], f[2], f[1]))
                    tris.append((f[0], f[3], f[2]))
                else:
                    tris.append((f[0], f[1], f[2]))
                    tris.append((f[0], f[2], f[3]))

        tri_arr = np.array(tris, dtype=np.uint32)
        normals = np.zeros_like(verts, dtype=np.float64)
        v0 = verts[tri_arr[:, 0]]
        v1 = verts[tri_arr[:, 1]]
        v2 = verts[tri_arr[:, 2]]
        fn = np.cross(v1 - v0, v2 - v0)
        for k in range(3):
            np.add.at(normals, tri_arr[:, k], fn)

        lengths = np.linalg.norm(normals, axis=1, keepdims=True)
        lengths = np.where(lengths < 1e-8, 1.0, lengths)
        normals = normals / lengths
        return verts.astype(np.float32), normals.astype(np.float32), tri_arr.reshape(-1), fn

    v, norm, idx, fn = _build(False)
    tris = idx.reshape(-1, 3)
    centroid = v.mean(axis=0)
    signed_vol = float(np.sum(np.einsum("ij,ij->i", v[tris[:, 0]] - centroid, fn)))
    if signed_vol < 0:
        v, norm, idx, _ = _build(True)
    return v, norm, idx


def build_lofted_shell(
    rings: Sequence[np.ndarray],
    cap_bottom: bool = True,
    cap_top: bool = True,
    subdiv: int = 2,
    crease_rings: Sequence[int] = (),
) -> Tuple[np.ndarray, np.ndarray, np.ndarray]:
    m = len(rings)
    n = len(rings[0])
    verts_list = [pt for ring in rings for pt in ring]
    faces: List[List[int]] = []
    creases: Set[Tuple[int, int]] = set()

    for ri in range(m - 1):
        for i in range(n):
            ni = (i + 1) % n
            faces.append([ri * n + i, ri * n + ni, (ri + 1) * n + ni, (ri + 1) * n + i])

    for cr in crease_rings:
        if 0 <= cr < m:
            for i in range(n):
                creases.add(_edge_key(cr * n + i, cr * n + ((i + 1) % n)))

    if cap_bottom:
        center = rings[0].mean(axis=0)
        c_idx = len(verts_list)
        verts_list.append(center)
        for i in range(n):
            ni = (i + 1) % n
            faces.append([c_idx, ni, i])
            creases.add(_edge_key(i, ni))

    if cap_top:
        center = rings[-1].mean(axis=0)
        c_idx = len(verts_list)
        verts_list.append(center)
        base = (m - 1) * n
        for i in range(n):
            ni = (i + 1) % n
            faces.append([c_idx, base + i, base + ni])
            creases.add(_edge_key(base + i, base + ni))

    verts = np.array(verts_list, dtype=np.float64)
    if subdiv > 0:
        verts, faces = subdivide_catmull_clark(verts, faces, iterations=subdiv, crease_edges=creases)

    return quads_to_outward_tris(verts, faces)


def squircle_ring(
    cx: float,
    cy: float,
    cz: float,
    rx: float,
    rz: float,
    n: int = 20,
    squareness: float = 0.25,
    front_bulge: float = 1.0,
    back_bulge: float = 1.0,
) -> np.ndarray:
    pts = []
    # Superellipse exponent: 1.0 = exact circle (p=2), smaller -> rounded square/armor contour (never diamond >1.0!)
    exp = max(0.45, 1.0 - squareness * 0.65)
    for i in range(n):
        ang = (i / n) * math.pi * 2.0
        ca, sa = math.cos(ang), math.sin(ang)
        ux = math.copysign(abs(ca) ** exp, ca) * rx
        uz = math.copysign(abs(sa) ** exp, sa) * rz
        if sa > 0:
            uz *= front_bulge
        else:
            uz *= back_bulge
        pts.append([cx + ux, cy, cz + uz])
    return np.array(pts, dtype=np.float64)


def make_beveled_polygon_plate(
    poly_2d: Sequence[Tuple[float, float]],
    z_front: float,
    z_back: float,
    bevel: float = 0.015,
    front_curve_z: float = 0.0,
    subdiv: int = 1,
    crease: bool = True,
) -> Tuple[np.ndarray, np.ndarray, np.ndarray]:
    pts2 = np.array(poly_2d, dtype=np.float64)
    # Ensure consistent 2D CCW order automatically
    area2 = sum(
        (pts2[i][0] * pts2[(i + 1) % len(pts2)][1] - pts2[(i + 1) % len(pts2)][0] * pts2[i][1])
        for i in range(len(pts2))
    )
    if area2 < 0:
        pts2 = pts2[::-1]

    center = pts2.mean(axis=0)
    n = len(pts2)
    max_r = np.max(np.linalg.norm(pts2 - center, axis=1)) + 1e-5

    inner_front = []
    outer_mid = []
    outer_back = []
    for p in pts2:
        dir_v = p - center
        norm = np.linalg.norm(dir_v)
        shrink = dir_v * max(0.22, (norm - bevel) / max(norm, 1e-6))
        rad_factor = max(0.0, 1.0 - (norm / max_r) ** 2)
        dz = front_curve_z * rad_factor
        inner_front.append([center[0] + shrink[0], center[1] + shrink[1], z_front + dz])
        outer_mid.append([p[0], p[1], z_front - bevel * 0.5 + dz * 0.45])
        outer_back.append([p[0], p[1], z_back])

    verts = np.array(inner_front + outer_mid + outer_back, dtype=np.float64)
    cf = np.array([[center[0], center[1], z_front + front_curve_z]])
    cb = np.array([[center[0], center[1], z_back]])
    verts = np.vstack([verts, cf, cb])
    cf_idx = 3 * n
    cb_idx = 3 * n + 1

    faces: List[List[int]] = []
    creases: Set[Tuple[int, int]] = set()
    for i in range(n):
        ni = (i + 1) % n
        faces.append([cf_idx, i, ni])
        faces.append([i, n + i, n + ni, ni])
        faces.append([n + i, 2 * n + i, 2 * n + ni, n + ni])
        faces.append([cb_idx, 2 * n + ni, 2 * n + i])
        if crease:
            creases.add(_edge_key(n + i, n + ni))
            creases.add(_edge_key(2 * n + i, 2 * n + ni))

    if subdiv > 0:
        verts, faces = subdivide_catmull_clark(verts, faces, iterations=subdiv, crease_edges=creases)
    return quads_to_outward_tris(verts, faces)


def make_beveled_disc_z(
    cx: float,
    cy: float,
    cz: float,
    outer_r: float,
    depth: float,
    n: int = 24,
) -> Tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Crisp circular Z-facing machined disc with clean chamfers (never collapses to a diamond!)."""
    rings = [
        squircle_ring(0.0, -depth * 0.5, 0.0, outer_r * 0.96, outer_r * 0.96, n=n, squareness=0.05),
        squircle_ring(0.0, 0.0, 0.0, outer_r, outer_r, n=n, squareness=0.05),
        squircle_ring(0.0, depth * 0.5, 0.0, outer_r * 0.88, outer_r * 0.88, n=n, squareness=0.05),
    ]
    v, nrm, idx = build_lofted_shell(rings, subdiv=1, crease_rings=(0, 1, 2))
    rv = np.column_stack([cx + v[:, 0], cy + v[:, 2], cz + v[:, 1]]).astype(np.float32)
    rn = np.column_stack([nrm[:, 0], nrm[:, 2], nrm[:, 1]]).astype(np.float32)
    return rv, rn, idx


@dataclass
class SkinnedPrimitiveSpec:
    name: str
    material_idx: int
    verts: np.ndarray
    normals: np.ndarray
    indices: np.ndarray
    joints: np.ndarray
    weights: np.ndarray


@dataclass
class BoneSpec:
    name: str
    parent: Optional[int]
    translation: Tuple[float, float, float]


def rigid_skin(count: int, bone_idx: int) -> Tuple[np.ndarray, np.ndarray]:
    j = np.zeros((count, 4), dtype=np.uint16)
    w = np.zeros((count, 4), dtype=np.float32)
    j[:, 0] = bone_idx
    w[:, 0] = 1.0
    return j, w


def blended_y_skin(verts: np.ndarray, bone_low: int, bone_high: int, y_min: float, y_max: float) -> Tuple[np.ndarray, np.ndarray]:
    n = len(verts)
    j = np.zeros((n, 4), dtype=np.uint16)
    w = np.zeros((n, 4), dtype=np.float32)
    t = np.clip((verts[:, 1] - y_min) / max(1e-5, y_max - y_min), 0.0, 1.0)
    s = t * t * (3.0 - 2.0 * t)
    j[:, 0] = bone_low
    j[:, 1] = bone_high
    w[:, 0] = (1.0 - s).astype(np.float32)
    w[:, 1] = s.astype(np.float32)
    return j, w


def export_rigged_glb(
    out_path: str,
    bones: Sequence[BoneSpec],
    primitives: Sequence[SkinnedPrimitiveSpec],
    materials: Sequence[dict],
) -> None:
    bin_chunks: List[bytes] = []
    buffer_views: List[dict] = []
    accessors: List[dict] = []

    def append_bin(data: bytes, target: Optional[int] = None) -> int:
        offset = sum(len(c) for c in bin_chunks)
        pad = (-len(data)) % 4
        bin_chunks.append(data + (b"\x00" * pad))
        bv = {"buffer": 0, "byteOffset": offset, "byteLength": len(data)}
        if target is not None:
            bv["target"] = target
        bv_idx = len(buffer_views)
        buffer_views.append(bv)
        return bv_idx

    gltf_primitives: List[dict] = []
    for prim in primitives:
        pos_f32 = prim.verts.astype(np.float32)
        nrm_f32 = prim.normals.astype(np.float32)
        jnt_u16 = prim.joints.astype(np.uint16)
        wgt_f32 = prim.weights.astype(np.float32)
        idx_u32 = prim.indices.astype(np.uint32)

        bv_pos = append_bin(pos_f32.tobytes(), 34962)
        bv_nrm = append_bin(nrm_f32.tobytes(), 34962)
        bv_jnt = append_bin(jnt_u16.tobytes(), 34962)
        bv_wgt = append_bin(wgt_f32.tobytes(), 34962)
        bv_idx = append_bin(idx_u32.tobytes(), 34963)

        acc_pos = len(accessors)
        accessors.append({
            "bufferView": bv_pos, "componentType": 5126, "count": len(pos_f32), "type": "VEC3",
            "min": [float(x) for x in pos_f32.min(axis=0)],
            "max": [float(x) for x in pos_f32.max(axis=0)],
        })
        acc_nrm = len(accessors)
        accessors.append({"bufferView": bv_nrm, "componentType": 5126, "count": len(nrm_f32), "type": "VEC3"})
        acc_jnt = len(accessors)
        accessors.append({"bufferView": bv_jnt, "componentType": 5123, "count": len(jnt_u16), "type": "VEC4"})
        acc_wgt = len(accessors)
        accessors.append({"bufferView": bv_wgt, "componentType": 5126, "count": len(wgt_f32), "type": "VEC4"})
        acc_idx = len(accessors)
        accessors.append({"bufferView": bv_idx, "componentType": 5125, "count": len(idx_u32), "type": "SCALAR"})

        gltf_primitives.append({
            "attributes": {"POSITION": acc_pos, "NORMAL": acc_nrm, "JOINTS_0": acc_jnt, "WEIGHTS_0": acc_wgt},
            "indices": acc_idx,
            "material": prim.material_idx,
            "mode": 4,
        })

    world_pos: List[Tuple[float, float, float]] = []
    nodes: List[dict] = []
    children_map: Dict[int, List[int]] = defaultdict(list)

    for bi, bone in enumerate(bones):
        if bone.parent is None:
            wx, wy, wz = bone.translation
        else:
            px, py, pz = world_pos[bone.parent]
            wx, wy, wz = px + bone.translation[0], py + bone.translation[1], pz + bone.translation[2]
            children_map[bone.parent].append(bi)
        world_pos.append((wx, wy, wz))
        nodes.append({"name": bone.name, "translation": list(bone.translation)})

    for bi, ch in children_map.items():
        nodes[bi]["children"] = ch

    ibms = np.zeros((len(bones), 16), dtype=np.float32)
    for bi, (wx, wy, wz) in enumerate(world_pos):
        mat = np.eye(4, dtype=np.float32)
        mat[3, 0] = -wx
        mat[3, 1] = -wy
        mat[3, 2] = -wz
        ibms[bi] = mat.reshape(-1)

    bv_ibm = append_bin(ibms.tobytes())
    acc_ibm = len(accessors)
    accessors.append({"bufferView": bv_ibm, "componentType": 5126, "count": len(bones), "type": "MAT4"})

    mesh_node_idx = len(nodes)
    nodes.append({"name": "IronManChibiSculpt", "mesh": 0, "skin": 0})

    bin_blob = b"".join(bin_chunks)
    gltf = {
        "asset": {"version": "2.0", "generator": "ME. Chibi Subdivision Sculpt & Rig Compiler v2"},
        "scene": 0,
        "scenes": [{"name": "IronManChibiScene", "nodes": [0, mesh_node_idx]}],
        "nodes": nodes,
        "skins": [{"name": "IronManChibiSkeleton", "joints": list(range(len(bones))), "inverseBindMatrices": acc_ibm, "skeleton": 0}],
        "meshes": [{"name": "IronManChibiMesh", "primitives": gltf_primitives}],
        "materials": list(materials),
        "buffers": [{"byteLength": len(bin_blob)}],
        "bufferViews": buffer_views,
        "accessors": accessors,
    }

    json_bytes = json.dumps(gltf, separators=(",", ":")).encode("utf-8")
    json_bytes += b" " * ((-len(json_bytes)) % 4)
    bin_blob += b"\x00" * ((-len(bin_blob)) % 4)

    total_len = 12 + 8 + len(json_bytes) + 8 + len(bin_blob)
    header = struct.pack("<III", 0x46546C67, 2, total_len)
    chunk0 = struct.pack("<II", len(json_bytes), 0x4E4F534A) + json_bytes
    chunk1 = struct.pack("<II", len(bin_blob), 0x004E4942) + bin_blob

    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    with open(out_path, "wb") as f:
        f.write(header)
        f.write(chunk0)
        f.write(chunk1)


def build_iron_man_chibi_glb(out_path: str) -> dict:
    # TRUE LINEAR-SPACE PBR COLORS (converted cleanly from sRGB target hex values!):
    # Crimson sRGB ~#A8111A -> linear [0.39, 0.006, 0.011]
    # Warm Metallic Gold sRGB ~#F2B429 -> linear [0.89, 0.46, 0.025]
    # Ice Cyan Core -> saturated linear cyan [0.06, 0.58, 0.92] + controlled emissive [0.04, 0.58, 0.95]
    materials = [
        {
            "name": "CrimsonArmorSatin",
            "pbrMetallicRoughness": {
                "baseColorFactor": [0.39, 0.007, 0.012, 1.0],
                "metallicFactor": 0.42,
                "roughnessFactor": 0.34,
            },
        },
        {
            "name": "WarmGoldPlate",
            "pbrMetallicRoughness": {
                "baseColorFactor": [0.89, 0.46, 0.028, 1.0],
                "metallicFactor": 0.62,
                "roughnessFactor": 0.28,
            },
        },
        {
            "name": "DarkSuitSeam",
            "pbrMetallicRoughness": {
                "baseColorFactor": [0.035, 0.040, 0.055, 1.0],
                "metallicFactor": 0.38,
                "roughnessFactor": 0.54,
            },
        },
        {
            "name": "CyanRepulsorCore",
            "pbrMetallicRoughness": {
                "baseColorFactor": [0.12, 0.72, 0.96, 1.0],
                "metallicFactor": 0.05,
                "roughnessFactor": 0.2,
            },
            "emissiveFactor": [0.06, 0.62, 0.95],
        },
        {
            "name": "DarkBezelRecess",
            "pbrMetallicRoughness": {
                "baseColorFactor": [0.012, 0.015, 0.022, 1.0],
                "metallicFactor": 0.25,
                "roughnessFactor": 0.62,
            },
        },
    ]
    MAT_CRIMSON = 0
    MAT_GOLD = 1
    MAT_SEAM = 2
    MAT_CYAN = 3
    MAT_BEZEL = 4

    bones = [
        BoneSpec("Root", None, (0.0, 0.0, 0.0)),           # 0
        BoneSpec("Pelvis", 0, (0.0, 0.56, 0.0)),            # 1
        BoneSpec("Spine", 1, (0.0, 0.22, 0.0)),             # 2
        BoneSpec("Chest", 2, (0.0, 0.22, 0.0)),             # 3
        BoneSpec("Head", 3, (0.0, 0.16, 0.0)),              # 4
        BoneSpec("ShoulderL", 3, (0.37, 0.04, 0.0)),        # 5
        BoneSpec("ArmL", 5, (0.06, -0.10, 0.0)),            # 6
        BoneSpec("ForearmL", 6, (0.02, -0.16, 0.0)),        # 7
        BoneSpec("HandL", 7, (0.0, -0.22, 0.0)),            # 8
        BoneSpec("ShoulderR", 3, (-0.37, 0.04, 0.0)),       # 9
        BoneSpec("ArmR", 9, (-0.06, -0.10, 0.0)),           # 10
        BoneSpec("ForearmR", 10, (-0.02, -0.16, 0.0)),      # 11
        BoneSpec("HandR", 11, (0.0, -0.22, 0.0)),           # 12
        BoneSpec("ThighL", 1, (0.16, -0.08, 0.0)),          # 13
        BoneSpec("ShinL", 13, (0.0, -0.20, 0.0)),           # 14
        BoneSpec("FootL", 14, (0.0, -0.22, 0.02)),          # 15
        BoneSpec("ThighR", 1, (-0.16, -0.08, 0.0)),         # 16
        BoneSpec("ShinR", 16, (0.0, -0.20, 0.0)),           # 17
        BoneSpec("FootR", 17, (0.0, -0.22, 0.02)),          # 18
    ]

    primitives: List[SkinnedPrimitiveSpec] = []

    def add_prim(name: str, mat_idx: int, v: np.ndarray, n: np.ndarray, idx: np.ndarray, j: np.ndarray, w: np.ndarray):
        primitives.append(SkinnedPrimitiveSpec(name, mat_idx, v, n, idx, j, w))

    # ------------------------------------------------------------------
    # A. CHIBI HELMET (44% of height, front dome recessed cleanly behind FULL SOLID GOLD FACEPLATE!)
    # ------------------------------------------------------------------
    helmet_rings = [
        squircle_ring(0.0, 1.15, -0.03, 0.29, 0.30, n=24, squareness=0.28, front_bulge=0.72),
        squircle_ring(0.0, 1.25, -0.02, 0.38, 0.39, n=24, squareness=0.30, front_bulge=0.76),
        squircle_ring(0.0, 1.42, -0.01, 0.44, 0.44, n=24, squareness=0.32, front_bulge=0.78),
        squircle_ring(0.0, 1.60, -0.01, 0.445, 0.445, n=24, squareness=0.30, front_bulge=0.80),
        squircle_ring(0.0, 1.77, -0.02, 0.41, 0.415, n=24, squareness=0.25, front_bulge=0.92),
        squircle_ring(0.0, 1.92, -0.03, 0.295, 0.30, n=24, squareness=0.20, front_bulge=0.96),
        squircle_ring(0.0, 1.99, -0.04, 0.135, 0.14, n=24, squareness=0.14, front_bulge=0.96),
    ]
    hv, hn, hi = build_lofted_shell(helmet_rings, subdiv=2, crease_rings=(0,))
    j, w = rigid_skin(len(hv), 4)
    add_prim("HelmetOuterCrimson", MAT_CRIMSON, hv, hn, hi, j, w)

    # Raised Crown Forehead Crest Ridge
    crest_rings = [
        squircle_ring(0.0, 1.73, 0.31, 0.062, 0.09, n=12, squareness=0.55),
        squircle_ring(0.0, 1.88, 0.22, 0.066, 0.14, n=12, squareness=0.55),
        squircle_ring(0.0, 1.99, 0.02, 0.060, 0.22, n=12, squareness=0.55),
        squircle_ring(0.0, 1.86, -0.27, 0.055, 0.14, n=12, squareness=0.50),
    ]
    cv, cn, ci = build_lofted_shell(crest_rings, subdiv=1)
    j, w = rigid_skin(len(cv), 4)
    add_prim("HelmetCrownCrest", MAT_CRIMSON, cv, cn, ci, j, w)

    # FULL SOLID SCULPTED WARM GOLD FACEPLATE (nested deep z_back=0.18 -> protruding smoothly to z_front=0.415!)
    # Notice: helmet anterior extends only to ~0.34, so ZERO red ever clips through Gold face!
    face_poly = [
        (-0.245, 1.735),
        (-0.085, 1.745),
        (0.0, 1.685),    # Brow step V-dip!
        (0.085, 1.745),
        (0.245, 1.735),
        (0.320, 1.565),
        (0.285, 1.355),
        (0.175, 1.195),
        (0.0, 1.165),    # Strong heroic chin
        (-0.175, 1.195),
        (-0.285, 1.355),
        (-0.320, 1.565),
    ]
    fv, fn, fi = make_beveled_polygon_plate(
        face_poly,
        z_front=0.415,
        z_back=0.18,
        bevel=0.024,
        front_curve_z=0.055,
        subdiv=1,
        crease=True,
    )
    j, w = rigid_skin(len(fv), 4)
    add_prim("HelmetGoldFaceplate", MAT_GOLD, fv, fn, fi, j, w)

    # Crimson Temple/Cheek Side Armor Guards seamlessly hugging gold faceplate border back into dome
    for sign, tag in ((-1, "R"), (1, "L")):
        cheek_poly = [
            (sign * 0.285, 1.635),
            (sign * 0.375, 1.565),
            (sign * 0.355, 1.295),
            (sign * 0.245, 1.235),
        ]
        ckv, ckn, cki = make_beveled_polygon_plate(cheek_poly, z_front=0.388, z_back=0.04, bevel=0.016, front_curve_z=0.018)
        j, w = rigid_skin(len(ckv), 4)
        add_prim(f"HelmetCheekFlange{tag}", MAT_CRIMSON, ckv, ckn, cki, j, w)

        # Dark Eye Socket Recess Bezel + Glowing Trapezoidal Cyan Lens sitting flush on Gold Faceplate!
        bezel_poly = [
            (sign * 0.058, 1.555),
            (sign * 0.228, 1.588),
            (sign * 0.215, 1.512),
            (sign * 0.064, 1.502),
        ]
        bv, bn, bi = make_beveled_polygon_plate(bezel_poly, z_front=0.456, z_back=0.38, bevel=0.008, front_curve_z=0.006, subdiv=1)
        j, w = rigid_skin(len(bv), 4)
        add_prim(f"EyeBezel{tag}", MAT_BEZEL, bv, bn, bi, j, w)

        eye_poly = [
            (sign * 0.072, 1.545),
            (sign * 0.210, 1.572),
            (sign * 0.200, 1.522),
            (sign * 0.076, 1.514),
        ]
        ev, en, ei = make_beveled_polygon_plate(eye_poly, z_front=0.468, z_back=0.43, bevel=0.004, front_curve_z=0.008, subdiv=1)
        j, w = rigid_skin(len(ev), 4)
        add_prim(f"EyeGlow{tag}", MAT_CYAN, ev, en, ei, j, w)

        # Integrated Sculpted Side Ear Disc Housing
        ear_outer = [
            squircle_ring(0.0, 0.0, 0.0, 0.132, 0.132, n=20, squareness=0.1),
            squircle_ring(0.0, 0.055, 0.0, 0.120, 0.120, n=20, squareness=0.1),
        ]
        eov, eon, eoi = build_lofted_shell(ear_outer, subdiv=1)
        rot_eov = np.column_stack([sign * (0.405 + eov[:, 1]), 1.50 + eov[:, 2], eov[:, 0] * sign]).astype(np.float32)
        rot_eon = np.column_stack([sign * eon[:, 1], eon[:, 2], sign * eon[:, 0]]).astype(np.float32)
        j, w = rigid_skin(len(rot_eov), 4)
        add_prim(f"EarCupCrimson{tag}", MAT_CRIMSON, rot_eov, rot_eon, eoi, j, w)

        ear_hub = [
            squircle_ring(0.0, 0.045, 0.0, 0.076, 0.076, n=20, squareness=0.1),
            squircle_ring(0.0, 0.078, 0.0, 0.062, 0.062, n=20, squareness=0.1),
        ]
        ehv, ehn, ehi = build_lofted_shell(ear_hub, subdiv=1)
        rot_ehv = np.column_stack([sign * (0.405 + ehv[:, 1]), 1.50 + ehv[:, 2], ehv[:, 0] * sign]).astype(np.float32)
        rot_ehn = np.column_stack([sign * ehn[:, 1], ehn[:, 2], sign * ehn[:, 0]]).astype(np.float32)
        j, w = rigid_skin(len(rot_ehv), 4)
        add_prim(f"EarHubGold{tag}", MAT_GOLD, rot_ehv, rot_ehn, ehi, j, w)

    # Jawline Horizontal Mouth Vent Slit (positioned cleanly lower on strong chin!)
    mouth_poly = [(-0.075, 1.228), (0.075, 1.228), (0.062, 1.204), (-0.062, 1.204)]
    mv, mn, mi = make_beveled_polygon_plate(mouth_poly, z_front=0.436, z_back=0.35, bevel=0.005, subdiv=1)
    j, w = rigid_skin(len(mv), 4)
    add_prim("HelmetMouthVent", MAT_BEZEL, mv, mn, mi, j, w)

    # Sturdy Gunmetal Gorget Neck Collar
    collar_rings = [
        squircle_ring(0.0, 1.07, -0.02, 0.27, 0.23, n=20, squareness=0.3),
        squircle_ring(0.0, 1.16, -0.02, 0.25, 0.21, n=20, squareness=0.25),
    ]
    gv, gn, gi = build_lofted_shell(collar_rings, subdiv=1)
    j, w = rigid_skin(len(gv), 3)
    add_prim("NeckGorgetCollar", MAT_SEAM, gv, gn, gi, j, w)

    # ------------------------------------------------------------------
    # B. BROAD COMPACT CHIBI TORSO & PELVIS + ROUND BEVELED ARC REACTOR
    # ------------------------------------------------------------------
    torso_rings = [
        squircle_ring(0.0, 0.50, 0.00, 0.29, 0.22, n=22, squareness=0.45),
        squircle_ring(0.0, 0.66, 0.01, 0.305, 0.235, n=22, squareness=0.48),
        squircle_ring(0.0, 0.83, 0.02, 0.34, 0.26, n=22, squareness=0.52),
        squircle_ring(0.0, 0.99, 0.03, 0.395, 0.275, n=22, squareness=0.55),
        squircle_ring(0.0, 1.11, 0.00, 0.33, 0.24, n=22, squareness=0.45),
    ]
    tv, tn, ti = build_lofted_shell(torso_rings, subdiv=2)
    j, w = blended_y_skin(tv, 1, 3, 0.54, 1.02)
    add_prim("TorsoArmourCore", MAT_CRIMSON, tv, tn, ti, j, w)

    # Smooth Upper Chest Carapace sitting cleanly ON front pectoral zone (zero rib edge z-fight!)
    chest_poly = [
        (-0.27, 1.09),
        (-0.14, 1.07),
        (0.0, 1.025),
        (0.14, 1.07),
        (0.27, 1.09),
        (0.32, 0.92),
        (0.21, 0.855),
        (-0.21, 0.855),
        (-0.32, 0.92),
    ]
    cpv, cpn, cpi = make_beveled_polygon_plate(
        chest_poly, z_front=0.312, z_back=0.10, bevel=0.02, front_curve_z=0.036
    )
    j, w = rigid_skin(len(cpv), 3)
    add_prim("ChestCarapacePlate", MAT_CRIMSON, cpv, cpn, cpi, j, w)

    # Flush Gold Abdominal Armor Trim & Waist Belt (wrapped continuously around circumference!)
    for ry, rx, rz, mat, b_idx in (
        (0.77, 0.328, 0.258, MAT_GOLD, 2),
        (0.67, 0.312, 0.248, MAT_SEAM, 2),
        (0.57, 0.304, 0.236, MAT_GOLD, 1),
    ):
        rib_rings = [
            squircle_ring(0.0, ry - 0.028, 0.015, rx, rz, n=22, squareness=0.52),
            squircle_ring(0.0, ry + 0.028, 0.015, rx, rz, n=22, squareness=0.52),
        ]
        rv, rn, ri = build_lofted_shell(rib_rings, subdiv=1)
        j, w = rigid_skin(len(rv), b_idx)
        add_prim(f"WaistBand_{int(ry*100)}", mat, rv, rn, ri, j, w)

    # Crisp Circular Machined Arc Reactor sitting 100% PROUD of chest armor curve!
    arc_y, arc_z = 0.96, 0.354
    av, an, ai = make_beveled_disc_z(0.0, arc_y, arc_z, 0.118, 0.032, n=28)
    j, w = rigid_skin(len(av), 3)
    add_prim("ArcReactorGoldOuter", MAT_GOLD, av, an, ai, j, w)

    abv, abn, abi = make_beveled_disc_z(0.0, arc_y, arc_z + 0.009, 0.090, 0.026, n=28)
    j, w = rigid_skin(len(abv), 3)
    add_prim("ArcReactorRecessRing", MAT_BEZEL, abv, abn, abi, j, w)

    acv, acn, aci = make_beveled_disc_z(0.0, arc_y, arc_z + 0.015, 0.068, 0.022, n=28)
    j, w = rigid_skin(len(acv), 3)
    add_prim("ArcReactorCyanCore", MAT_CYAN, acv, acn, aci, j, w)

    # Back Spine Thruster Housing & Gold Dorsal Flaps (cleanly mounted onto rear z_front=-0.12 .. z_back=-0.29!)
    back_poly = [(-0.20, 1.06), (0.20, 1.06), (0.23, 0.80), (0.14, 0.69), (-0.14, 0.69), (-0.23, 0.80)]
    bpv, bpn, bpi = make_beveled_polygon_plate(back_poly, z_front=-0.12, z_back=-0.275, bevel=0.018)
    j, w = rigid_skin(len(bpv), 3)
    add_prim("BackSpinePack", MAT_CRIMSON, bpv, bpn, bpi, j, w)

    for sign, tag in ((-1, "R"), (1, "L")):
        flap_poly = [(sign * 0.06, 1.03), (sign * 0.21, 1.05), (sign * 0.18, 0.86), (sign * 0.06, 0.83)]
        flv, fln, fli = make_beveled_polygon_plate(flap_poly, z_front=-0.24, z_back=-0.305, bevel=0.012)
        j, w = rigid_skin(len(flv), 3)
        add_prim(f"DorsalAirbrake{tag}", MAT_GOLD, flv, fln, fli, j, w)

    # Compact Pelvis Hip Shield (confined strictly inside torso hip zone, ZERO rear poking!)
    pelv_rings = [
        squircle_ring(0.0, 0.42, 0.00, 0.14, 0.17, n=20, squareness=0.5),
        squircle_ring(0.0, 0.49, 0.00, 0.28, 0.22, n=20, squareness=0.5),
        squircle_ring(0.0, 0.55, 0.00, 0.295, 0.225, n=20, squareness=0.5),
    ]
    pv, pn, pi = build_lofted_shell(pelv_rings, subdiv=2)
    j, w = rigid_skin(len(pv), 1)
    add_prim("PelvisArmorWrap", MAT_CRIMSON, pv, pn, pi, j, w)

    # ------------------------------------------------------------------
    # C. SHORT POWERFUL ARMS, INTEGRATED PAULDRONS, FLARED GAUNTLETS & 5-FINGER HANDS
    # ------------------------------------------------------------------
    for sign, tag, sh_b, arm_b, fa_b, hd_b in (
        (1, "L", 5, 6, 7, 8),
        (-1, "R", 9, 10, 11, 12),
    ):
        sx, sy = sign * 0.38, 1.04
        pauldron_rings = [
            squircle_ring(sx + sign * 0.02, sy - 0.12, 0.0, 0.158, 0.168, n=18, squareness=0.45),
            squircle_ring(sx + sign * 0.01, sy - 0.02, 0.0, 0.168, 0.178, n=18, squareness=0.48),
            squircle_ring(sx - sign * 0.04, sy + 0.08, 0.0, 0.136, 0.146, n=18, squareness=0.40),
        ]
        plv, pln, pli = build_lofted_shell(pauldron_rings, subdiv=2)
        j, w = rigid_skin(len(plv), sh_b)
        add_prim(f"ShoulderPauldronCrimson{tag}", MAT_CRIMSON, plv, pln, pli, j, w)

        p_trim = [
            squircle_ring(sx + sign * 0.025, sy - 0.09, 0.0, 0.171, 0.180, n=18, squareness=0.48),
            squircle_ring(sx + sign * 0.020, sy - 0.05, 0.0, 0.173, 0.182, n=18, squareness=0.48),
        ]
        ptv, ptn, pti = build_lofted_shell(p_trim, subdiv=1)
        j, w = rigid_skin(len(ptv), sh_b)
        add_prim(f"ShoulderPauldronGold{tag}", MAT_GOLD, ptv, ptn, pti, j, w)

        bx, by = sign * 0.43, 0.94
        bicep_rings = [
            squircle_ring(bx, by + 0.06, 0.0, 0.108, 0.108, n=16, squareness=0.35),
            squircle_ring(bx + sign * 0.015, by - 0.08, 0.0, 0.115, 0.115, n=16, squareness=0.38),
            squircle_ring(bx + sign * 0.02, by - 0.17, 0.0, 0.098, 0.098, n=16, squareness=0.35),
        ]
        biv, bin_, bii = build_lofted_shell(bicep_rings, subdiv=2)
        j, w = rigid_skin(len(biv), arm_b)
        add_prim(f"UpperArmGold{tag}", MAT_GOLD, biv, bin_, bii, j, w)

        ex, ey = sign * 0.45, 0.78
        elb_rings = [
            squircle_ring(ex, ey - 0.04, 0.0, 0.10, 0.10, n=16, squareness=0.35),
            squircle_ring(ex, ey + 0.03, 0.0, 0.10, 0.10, n=16, squareness=0.35),
        ]
        elv, eln, eli = build_lofted_shell(elb_rings, subdiv=1)
        j, w = rigid_skin(len(elv), fa_b)
        add_prim(f"ElbowFlexCuff{tag}", MAT_SEAM, elv, eln, eli, j, w)

        gaunt_rings = [
            squircle_ring(ex, ey - 0.22, 0.0, 0.120, 0.125, n=18, squareness=0.5),
            squircle_ring(ex, ey - 0.11, 0.0, 0.134, 0.138, n=18, squareness=0.52),
            squircle_ring(ex, ey - 0.01, 0.0, 0.120, 0.120, n=18, squareness=0.48),
        ]
        gnv, gnn, gni = build_lofted_shell(gaunt_rings, subdiv=2)
        j, w = rigid_skin(len(gnv), fa_b)
        add_prim(f"ForearmGauntletCrimson{tag}", MAT_CRIMSON, gnv, gnn, gni, j, w)

        # Oversized Expressive Hand: Left Clenched Fist | Right Spread Repulsor Blast Hand!
        hx, hy = sign * 0.45, 0.54
        palm_rings = [
            squircle_ring(hx, hy - 0.105, 0.00, 0.100, 0.062, n=18, squareness=0.55),
            squircle_ring(hx, hy - 0.040, 0.00, 0.108, 0.068, n=18, squareness=0.55),
            squircle_ring(hx, hy + 0.025, 0.00, 0.090, 0.062, n=18, squareness=0.45),
        ]
        pmv, pmn, pmi = build_lofted_shell(palm_rings, subdiv=1)
        j, w = rigid_skin(len(pmv), hd_b)
        add_prim(f"HandPalmCrimson{tag}", MAT_CRIMSON, pmv, pmn, pmi, j, w)

        # Clean Circular Palm Repulsor Disc mounted flush on +Z inner palm face (zero finger overlap!)
        rbv, rbn, rbi = make_beveled_disc_z(hx, hy - 0.038, 0.064, 0.056, 0.018, n=20)
        j, w = rigid_skin(len(rbv), hd_b)
        add_prim(f"PalmRepulsorGold{tag}", MAT_GOLD, rbv, rbn, rbi, j, w)

        rcov, rcon, rcoi = make_beveled_disc_z(hx, hy - 0.038, 0.072, 0.038, 0.014, n=20)
        j, w = rigid_skin(len(rcov), hd_b)
        add_prim(f"PalmRepulsorCyan{tag}", MAT_CYAN, rcov, rcon, rcoi, j, w)

        is_fist = tag == "L"
        finger_offsets_x = [-0.068, -0.023, 0.023, 0.068]
        for fi, fox in enumerate(finger_offsets_x):
            fx = hx + sign * fox
            if is_fist:
                f_rings = [
                    squircle_ring(fx, hy - 0.098, 0.00, 0.024, 0.025, n=10, squareness=0.35),
                    squircle_ring(fx, hy - 0.148, 0.045, 0.025, 0.025, n=10, squareness=0.35),
                    squircle_ring(fx, hy - 0.095, 0.088, 0.021, 0.022, n=10, squareness=0.35),
                ]
            else:
                spread = fox * 0.42
                f_len = 0.092 if fi in (1, 2) else 0.078
                f_rings = [
                    squircle_ring(fx, hy - 0.102, 0.00, 0.023, 0.023, n=10, squareness=0.35),
                    squircle_ring(fx + sign * spread * 0.55, hy - 0.102 - f_len * 0.55, -0.01, 0.022, 0.022, n=10, squareness=0.35),
                    squircle_ring(fx + sign * spread, hy - 0.102 - f_len, -0.025, 0.018, 0.018, n=10, squareness=0.35),
                ]
            fgv, fgn, fgi = build_lofted_shell(f_rings, subdiv=1)
            j, w = rigid_skin(len(fgv), hd_b)
            add_prim(f"Finger{fi}_{tag}", MAT_CRIMSON if fi % 2 == 0 else MAT_GOLD, fgv, fgn, fgi, j, w)

        if is_fist:
            th_rings = [
                squircle_ring(hx - sign * 0.088, hy - 0.03, 0.025, 0.026, 0.026, n=10, squareness=0.35),
                squircle_ring(hx - sign * 0.015, hy - 0.085, 0.095, 0.024, 0.024, n=10, squareness=0.35),
            ]
        else:
            th_rings = [
                squircle_ring(hx - sign * 0.094, hy - 0.025, 0.015, 0.026, 0.026, n=10, squareness=0.35),
                squircle_ring(hx - sign * 0.150, hy - 0.085, 0.025, 0.022, 0.022, n=10, squareness=0.35),
            ]
        thv, thn, thi = build_lofted_shell(th_rings, subdiv=1)
        j, w = rigid_skin(len(thv), hd_b)
        add_prim(f"Thumb_{tag}", MAT_GOLD, thv, thn, thi, j, w)

    # ------------------------------------------------------------------
    # D. SHORT POWERFUL LEGS, INTEGRATED KNEE SHIELDS & FLARED BOOTS
    # ------------------------------------------------------------------
    for sign, tag, th_b, sh_b, ft_b in (
        (1, "L", 13, 14, 15),
        (-1, "R", 16, 17, 18),
    ):
        lx = sign * 0.165
        th_rings = [
            squircle_ring(lx, 0.27, 0.00, 0.125, 0.128, n=18, squareness=0.42),
            squircle_ring(lx, 0.39, 0.00, 0.142, 0.145, n=18, squareness=0.45),
            squircle_ring(lx, 0.51, 0.00, 0.128, 0.132, n=18, squareness=0.40),
        ]
        thv, thn, thi = build_lofted_shell(th_rings, subdiv=2)
        j, w = rigid_skin(len(thv), th_b)
        add_prim(f"ThighCrimson{tag}", MAT_CRIMSON, thv, thn, thi, j, w)

        tg_rings = [
            squircle_ring(lx, 0.31, 0.00, 0.136, 0.138, n=18, squareness=0.45),
            squircle_ring(lx, 0.36, 0.00, 0.140, 0.142, n=18, squareness=0.45),
        ]
        tgv, tgn, tgi = build_lofted_shell(tg_rings, subdiv=1)
        j, w = rigid_skin(len(tgv), th_b)
        add_prim(f"ThighGoldBand{tag}", MAT_GOLD, tgv, tgn, tgi, j, w)

        kn_poly = [(lx - 0.088, 0.318), (lx + 0.088, 0.318), (lx + 0.075, 0.215), (lx, 0.195), (lx - 0.075, 0.215)]
        knv, knn, kni = make_beveled_polygon_plate(kn_poly, z_front=0.148, z_back=0.05, bevel=0.016, front_curve_z=0.016)
        j, w = rigid_skin(len(knv), sh_b)
        add_prim(f"KneeShieldGold{tag}", MAT_GOLD, knv, knn, kni, j, w)

        boot_rings = [
            squircle_ring(lx, 0.06, 0.00, 0.122, 0.126, n=18, squareness=0.42),
            squircle_ring(lx, 0.16, 0.00, 0.138, 0.142, n=18, squareness=0.48),
            squircle_ring(lx, 0.27, 0.00, 0.125, 0.128, n=18, squareness=0.44),
        ]
        btv, btn, bti = build_lofted_shell(boot_rings, subdiv=2)
        j, w = rigid_skin(len(btv), sh_b)
        add_prim(f"ShinBootCrimson{tag}", MAT_CRIMSON, btv, btn, bti, j, w)

        foot_rings = [
            squircle_ring(lx, 0.00, 0.065, 0.132, 0.178, n=18, squareness=0.58, front_bulge=1.08),
            squircle_ring(lx, 0.042, 0.060, 0.128, 0.172, n=18, squareness=0.55, front_bulge=1.06),
            squircle_ring(lx, 0.085, 0.035, 0.115, 0.140, n=18, squareness=0.48, front_bulge=1.02),
        ]
        ftv, ftn, fti = build_lofted_shell(foot_rings, subdiv=2, crease_rings=(0,))
        j, w = rigid_skin(len(ftv), ft_b)
        add_prim(f"BootSabaton{tag}", MAT_CRIMSON, ftv, ftn, fti, j, w)

        sole_rings = [
            squircle_ring(lx, 0.00, 0.065, 0.136, 0.184, n=18, squareness=0.6),
            squircle_ring(lx, 0.022, 0.065, 0.134, 0.180, n=18, squareness=0.6),
        ]
        slv, sln, sli = build_lofted_shell(sole_rings, subdiv=1, crease_rings=(0, 1))
        j, w = rigid_skin(len(slv), ft_b)
        add_prim(f"BootSoleSeam{tag}", MAT_SEAM, slv, sln, sli, j, w)

    export_rigged_glb(out_path, bones, primitives, materials)
    return {
        "out_path": out_path,
        "bones": len(bones),
        "primitives": len(primitives),
        "vertices": sum(len(p.verts) for p in primitives),
        "triangles": sum(len(p.indices) // 3 for p in primitives),
        "file_bytes": os.path.getsize(out_path),
    }


if __name__ == "__main__":
    target = os.path.join(
        os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
        "apps",
        "desktop",
        "src",
        "characters",
        "assets",
        "iron_man_chibi.glb",
    )
    print(json.dumps(build_iron_man_chibi_glb(target), indent=2))
