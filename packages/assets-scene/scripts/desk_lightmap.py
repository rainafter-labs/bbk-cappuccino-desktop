#!/usr/bin/env python3
# SPDX-FileCopyrightText: 2026 IceTeacher
# SPDX-License-Identifier: GPL-3.0-or-later
"""2009 靠窗书桌三时段（Day / Dusk / Night）Cycles CPU 间接光照 Lightmap 烘焙模块。"""

import math
from pathlib import Path
import numpy as np
from PIL import Image
import bpy
from mathutils import Euler, Vector


def ensure_lightmap_uv(static_objs: list[bpy.types.Object]) -> None:
    """为书桌与室内静态主体统一展开不重叠的第二套 UVMap_Lightmap（供 Three.js TEXCOORD_1 采样）。"""
    for ob in static_objs:
        if ob.type != "MESH":
            continue
        uvs = ob.data.uv_layers
        if "UVMap" not in uvs:
            uvs.new(name="UVMap")
        if "UVMap_Lightmap" not in uvs:
            uvs.new(name="UVMap_Lightmap")
        uvs["UVMap_Lightmap"].active = True

    bpy.ops.object.select_all(action="DESELECT")
    mesh_objs = [ob for ob in static_objs if ob.type == "MESH"]
    for ob in mesh_objs:
        ob.select_set(True)
    if mesh_objs:
        bpy.context.view_layer.objects.active = mesh_objs[0]
        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.mesh.select_all(action="SELECT")
        bpy.ops.uv.smart_project(angle_limit=math.radians(66.0), island_margin=0.04, scale_to_bounds=True)
        bpy.ops.object.mode_set(mode="OBJECT")

    for ob in mesh_objs:
        ob.data.uv_layers["UVMap"].active = True
        ob.data.uv_layers["UVMap"].active_render = True


def _configure_cpu_cycles(samples: int = 16) -> None:
    """强制使用 Cycles CPU + OpenImageDenoise 烘焙静态光照图（规避旧显卡 CUDA 架构不兼容问题）。"""
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = samples
    scene.cycles.max_bounces = 4
    scene.cycles.diffuse_bounces = 3
    scene.cycles.glossy_bounces = 2
    scene.cycles.use_denoising = True
    try:
        scene.cycles.denoiser = "OPENIMAGEDENOISE"
    except Exception:
        pass


def _setup_lighting_rig_for_slot(slot: str) -> tuple[bpy.types.Object, bpy.types.Object | None]:
    """根据 day / dusk / night 搭建临时太阳与台灯用于烘焙对应时段间接反弹光。"""
    scene = bpy.context.scene
    world = scene.world or bpy.data.worlds.new("Bake_World")
    scene.world = world
    bg = next((n for n in world.node_tree.nodes if n.type == "BACKGROUND"), None)

    sun_data = bpy.data.lights.new(f"_TmpSun_{slot}", "SUN")
    sun_obj = bpy.data.objects.new(f"_TmpSun_{slot}", sun_data)
    scene.collection.objects.link(sun_obj)

    lamp_obj = None
    if slot == "day":
        if bg:
            bg.inputs["Color"].default_value = (0.72, 0.84, 0.98, 1.0)
            bg.inputs["Strength"].default_value = 0.85
        sun_data.energy = 3.2
        sun_data.color = (1.0, 0.95, 0.86)
        sun_data.angle = math.radians(2.5)
        sun_obj.location = (1.2, 2.2, 1.5)
        sun_obj.rotation_euler = (Vector((0.0, -0.05, 0.0)) - sun_obj.location).to_track_quat("-Z", "Y").to_euler()
    elif slot == "dusk":
        if bg:
            bg.inputs["Color"].default_value = (0.68, 0.44, 0.42, 1.0)
            bg.inputs["Strength"].default_value = 0.55
        sun_data.energy = 2.4
        sun_data.color = (1.0, 0.56, 0.28)
        sun_data.angle = math.radians(3.5)
        sun_obj.location = (1.5, 2.4, 0.72)
        sun_obj.rotation_euler = (Vector((-0.08, -0.04, 0.0)) - sun_obj.location).to_track_quat("-Z", "Y").to_euler()
    else:
        if bg:
            bg.inputs["Color"].default_value = (0.09, 0.14, 0.26, 1.0)
            bg.inputs["Strength"].default_value = 0.35
        sun_data.energy = 0.15
        sun_data.color = (0.45, 0.62, 1.0)
        sun_obj.location = (-0.8, 2.2, 1.2)
        sun_obj.rotation_euler = (Vector((0.0, 0.0, 0.0)) - sun_obj.location).to_track_quat("-Z", "Y").to_euler()

        lamp_data = bpy.data.lights.new("_TmpDeskLamp_night", "SPOT")
        lamp_data.energy = 16.0
        lamp_data.color = (1.0, 0.78, 0.50)
        lamp_data.spot_size = math.radians(78.0)
        lamp_data.spot_blend = 0.45
        lamp_obj = bpy.data.objects.new("_TmpDeskLamp_night", lamp_data)
        scene.collection.objects.link(lamp_obj)
        lamp_obj.location = (0.38, -0.02, 0.31)
        lamp_obj.rotation_euler = (Vector((0.02, -0.04, 0.0)) - lamp_obj.location).to_track_quat("-Z", "Y").to_euler()

    return sun_obj, lamp_obj


def bake_three_time_lightmaps(
    static_objs: list[bpy.types.Object],
    out_dir: Path,
    size: int = 512,
    samples: int = 16,
) -> dict[str, Path]:
    """为书桌场景静态大件分别烘焙 day / dusk / night 三套间接光 Lightmap PNG。"""
    out_dir.mkdir(parents=True, exist_ok=True)
    ensure_lightmap_uv(static_objs)
    _configure_cpu_cycles(samples=samples)

    mesh_objs = [ob for ob in static_objs if ob.type == "MESH"]
    bake_nodes: list[tuple[bpy.types.Material, bpy.types.Node]] = []
    bake_img = bpy.data.images.new("_tmp_desk_lightmap", width=size, height=size, alpha=False, float_buffer=False)
    bake_img.colorspace_settings.name = "sRGB"

    seen_mats = set()
    for ob in mesh_objs:
        ob.data.uv_layers["UVMap_Lightmap"].active = True
        for mat in ob.data.materials:
            if mat and mat.name not in seen_mats:
                seen_mats.add(mat.name)
                nt = mat.node_tree
                tex_node = nt.nodes.new("ShaderNodeTexImage")
                tex_node.name = "_TmpBakeTarget"
                tex_node.image = bake_img
                nt.nodes.active = tex_node
                tex_node.select = True
                bake_nodes.append((mat, tex_node))

    results: dict[str, Path] = {}
    scene = bpy.context.scene
    scene.render.bake.use_pass_direct = False
    scene.render.bake.use_pass_indirect = True
    scene.render.bake.use_pass_color = False

    for slot in ("day", "dusk", "night"):
        bake_img.pixels.foreach_set(np.full(size * size * 4, 0.25, dtype=np.float32))
        sun_obj, lamp_obj = _setup_lighting_rig_for_slot(slot)

        bpy.ops.object.select_all(action="DESELECT")
        for ob in mesh_objs:
            ob.select_set(True)
        bpy.context.view_layer.objects.active = mesh_objs[0]
        bpy.ops.object.bake(type="DIFFUSE", pass_filter={"INDIRECT"}, margin=6, use_clear=False)

        buf = np.empty(size * size * 4, dtype=np.float32)
        bake_img.pixels.foreach_get(buf)
        arr = np.flipud(buf.reshape((size, size, 4)))[..., :3]
        # 提升微小间接光增益至可用 sRGB 范围
        rgb_u8 = np.round(np.clip(arr * 1.35, 0.0, 1.0) * 255.0).astype(np.uint8)
        out_path = out_dir / f"lightmap-{slot}.png"
        Image.fromarray(rgb_u8, mode="RGB").save(out_path)
        results[slot] = out_path

        bpy.data.objects.remove(sun_obj, do_unlink=True)
        if lamp_obj is not None:
            bpy.data.objects.remove(lamp_obj, do_unlink=True)

    for mat, node in bake_nodes:
        mat.node_tree.nodes.remove(node)
    bpy.data.images.remove(bake_img)
    for ob in mesh_objs:
        ob.data.uv_layers["UVMap"].active = True
        ob.data.uv_layers["UVMap"].active_render = True

    return results
