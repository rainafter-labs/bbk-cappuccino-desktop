#!/usr/bin/env python3
# SPDX-FileCopyrightText: 2026 IceTeacher
# SPDX-License-Identifier: GPL-3.0-or-later
"""2009 靠窗书桌场景 Blender 5.3 主生成脚本：书桌、铝合金推拉窗、窗帘、城市天际线、拟物道具与三套 Lightmap。"""

import json
import math
from pathlib import Path
import sys
import tempfile

SCRIPT_DIR = Path(__file__).resolve().parent
PKG_ROOT = SCRIPT_DIR.parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

import bpy
import bmesh
from mathutils import Euler

from desk_textures import generate_all_desk_textures
from desk_props import (
    _link_obj,
    _make_mesh_object,
    _assign_top_planar_uv,
    build_acrylic_stand,
    build_interactive_peripherals,
    build_lamp_assembly,
    build_narrative_still_life,
    make_pbr_material,
)
from desk_lightmap import bake_three_time_lightmaps


def _ensure_collection(name: str) -> bpy.types.Collection:
    if name in bpy.data.collections:
        return bpy.data.collections[name]
    col = bpy.data.collections.new(name)
    bpy.context.scene.collection.children.link(col)
    return col


def _clear_scene() -> None:
    for ob in list(bpy.data.objects):
        bpy.data.objects.remove(ob, do_unlink=True)
    for col in list(bpy.data.collections):
        bpy.data.collections.remove(col)
    bpy.data.orphans_purge(do_recursive=True)


def _add_box(name: str, center: tuple[float, float, float], size: tuple[float, float, float],
             col: bpy.types.Collection, mat: bpy.types.Material, parent: bpy.types.Object) -> bpy.types.Object:
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, verts=bm.verts, vec=size)
    ob = _make_mesh_object(name, bm, col, mat, smooth=False, parent=parent)
    ob.location = center
    return ob


def build_desk_structure(col: bpy.types.Collection, root: bpy.types.Object, tex_paths: dict[str, str]) -> list[bpy.types.Object]:
    """构建书桌主体、皮质桌垫、后墙推拉窗、半拉窗帘与窗外城市背景板。"""
    static_baked: list[bpy.types.Object] = []

    m_wood = make_pbr_material(
        "M_Desk_Wood",
        (0.74, 0.61, 0.45),
        roughness=0.50,
        image_path=tex_paths["wood_base"],
        rough_path=tex_paths["wood_rough"],
    )
    m_leg = make_pbr_material("M_Desk_MetalFrame", (0.20, 0.21, 0.23), roughness=0.42, metallic=0.75)
    m_mat = make_pbr_material("M_Desk_LeatherMat", (0.16, 0.14, 0.14), roughness=0.72, image_path=tex_paths["leather_mat"])
    m_wall = make_pbr_material("M_Desk_Wall", (0.86, 0.85, 0.82), roughness=0.88)
    m_alu = make_pbr_material("M_Desk_WindowAlu", (0.64, 0.66, 0.69), roughness=0.32, metallic=0.85)
    m_glass = make_pbr_material("M_Desk_WindowGlass", (0.90, 0.95, 0.98), roughness=0.05, transmission=0.88)
    m_glass.surface_render_method = "BLENDED"
    m_curtain = make_pbr_material("M_Desk_Curtain", (0.90, 0.88, 0.83), roughness=0.90)
    m_curtain.use_backface_culling = False
    m_ext = make_pbr_material(
        "M_Desk_Exterior",
        (1.0, 1.0, 1.0),
        roughness=0.95,
        image_path=tex_paths["exterior_day"],
    )
    m_ext.use_backface_culling = False

    # 1. 书桌桌面（顶面严格对齐 Z = 0.0）
    ob_top = _add_box("Desk_Tabletop", (0.0, 0.0, -0.014), (1.44, 0.72, 0.028), col, m_wood, root)
    _assign_top_planar_uv(ob_top, -0.72, 0.72, -0.36, 0.36)
    static_baked.append(ob_top)

    # 桌腿与裙板
    for idx, (lx, ly) in enumerate([(-0.66, -0.30), (0.66, -0.30), (-0.66, 0.30), (0.66, 0.30)], 1):
        _add_box(f"Desk_Leg_{idx}", (lx, ly, -0.384), (0.042, 0.042, 0.712), col, m_leg, root)
    _add_box("Desk_Apron", (0.0, 0.28, -0.068), (1.32, 0.022, 0.08), col, m_wood, root)

    # 2. 深色皮质桌垫（Z in [0.0 .. 0.003]）
    ob_mat = _add_box("Desk_LeatherMat", (0.0, -0.06, 0.0015), (0.58, 0.34, 0.003), col, m_mat, root)
    _assign_top_planar_uv(ob_mat, -0.29, 0.29, -0.17, 0.17)
    static_baked.append(ob_mat)

    # 手机放置基准锚点（桌面平放时中心高度 0.0098m）
    phone_anchor = bpy.data.objects.new("Desk_Phone_Anchor", None)
    phone_anchor.empty_display_type = "PLAIN_AXES"
    phone_anchor.empty_display_size = 0.02
    _link_obj(phone_anchor, col, parent=root)
    phone_anchor.location = (0.0, -0.06, 0.0098)

    # 3. 室内后墙（围合出窗洞 X in [-0.62, +0.54], Z in [0.16, 0.90]）与左侧墙/地板
    wall_parts = [
        ("Desk_Wall_BelowWin", (-0.04, 0.43, -0.29), (3.20, 0.09, 0.90)),
        ("Desk_Wall_AboveWin", (-0.04, 0.43, 1.18), (3.20, 0.09, 0.56)),
        ("Desk_Wall_Left", (-1.13, 0.43, 0.53), (1.02, 0.09, 0.74)),
        ("Desk_Wall_Right", (1.09, 0.43, 0.53), (1.10, 0.09, 0.74)),
        ("Desk_Wall_SideL", (-1.15, -0.35, 0.35), (0.08, 1.65, 2.20)),
        ("Desk_Room_Floor", (0.0, -0.25, -0.75), (3.20, 1.80, 0.02)),
    ]
    for w_name, center, size in wall_parts:
        ob_w = _add_box(w_name, center, size, col, m_wall, root)
        static_baked.append(ob_w)

    # 窗台板
    ob_sill = _add_box("Desk_WindowSill", (-0.04, 0.375, 0.15), (1.22, 0.12, 0.024), col, m_wall, root)
    static_baked.append(ob_sill)

    # 4. 铝合金推拉窗框（带垂直中梃与横向横梁，在下午光下投射窗框投影）
    win_parts = [
        ("Desk_Window_Top", (-0.04, 0.43, 0.89), (1.16, 0.04, 0.028)),
        ("Desk_Window_Bot", (-0.04, 0.43, 0.172), (1.16, 0.04, 0.024)),
        ("Desk_Window_Left", (-0.606, 0.43, 0.53), (0.028, 0.04, 0.72)),
        ("Desk_Window_Right", (0.526, 0.43, 0.53), (0.028, 0.04, 0.72)),
        ("Desk_Window_Mullion", (-0.04, 0.43, 0.53), (0.026, 0.036, 0.72)),
        ("Desk_Window_Transom", (-0.04, 0.43, 0.62), (1.14, 0.028, 0.022)),
    ]
    for f_name, center, size in win_parts:
        static_baked.append(_add_box(f_name, center, size, col, m_alu, root))

    ob_win_glass = _add_box("Desk_WindowGlass", (-0.04, 0.435, 0.53), (1.11, 0.004, 0.70), col, m_glass, root)
    ob_win_glass.visible_shadow = False

    # 5. 半拉浅色褶皱窗帘（左/右两片）
    for side_name, x0, x1 in [("Left", -0.68, -0.38), ("Right", 0.30, 0.60)]:
        bm_cur = bmesh.new()
        nx, nz = 12, 8
        verts_grid = []
        for iz in range(nz + 1):
            row = []
            z = 0.05 + (0.94 - 0.05) * (iz / nz)
            for ix in range(nx + 1):
                u = ix / nx
                x = x0 + (x1 - x0) * u
                y = 0.35 + 0.018 * math.sin(u * math.pi * 4.0)
                row.append(bm_cur.verts.new((x, y, z)))
            verts_grid.append(row)
        for iz in range(nz):
            for ix in range(nx):
                bm_cur.faces.new([
                    verts_grid[iz][ix],
                    verts_grid[iz][ix + 1],
                    verts_grid[iz + 1][ix + 1],
                    verts_grid[iz + 1][ix],
                ])
        ob_cur = _make_mesh_object(f"Desk_Curtain_{side_name}", bm_cur, col, m_curtain, smooth=True, parent=root)
        static_baked.append(ob_cur)

    # 6. 窗外 2.5D 城市天际线背景板（放在 Y = 1.60 远景，保留窗口视差；正面朝向 -Y_b 室内相机）
    bm_ext = bmesh.new()
    ew, eh = 3.2, 1.6
    e0 = bm_ext.verts.new((-ew * 0.5, 1.60, -0.15))
    e1 = bm_ext.verts.new((ew * 0.5, 1.60, -0.15))
    e2 = bm_ext.verts.new((ew * 0.5, 1.60, -0.15 + eh))
    e3 = bm_ext.verts.new((-ew * 0.5, 1.60, -0.15 + eh))
    f_ext = bm_ext.faces.new([e0, e1, e2, e3])
    uv_ext = bm_ext.loops.layers.uv.new("UVMap")
    for loop, uv_val in zip(f_ext.loops, [(0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0)]):
        loop[uv_ext].uv = uv_val
    ob_ext = _make_mesh_object("Desk_ExteriorBackdrop", bm_ext, col, m_ext, smooth=False, parent=root)
    ob_ext.visible_shadow = False
    return static_baked


def main() -> None:
    dist_dir = PKG_ROOT / "dist"
    dist_dir.mkdir(parents=True, exist_ok=True)
    raw_glb_path = dist_dir / "desk-2009.raw.glb"
    manifest_path = dist_dir / "desk-manifest.json"

    _clear_scene()
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"
    scene.unit_settings.scale_length = 1.0

    col = _ensure_collection("Desk_2009_Scene")
    root = bpy.data.objects.new("Root_Desk_2009", None)
    root.empty_display_type = "PLAIN_AXES"
    col.objects.link(root)

    with tempfile.TemporaryDirectory(prefix="bbk_desk_tex_") as tmp_str:
        tex_dir = Path(tmp_str)
        raw_tex = generate_all_desk_textures(tex_dir)
        tex_paths = {k: str(v) for k, v in raw_tex.items()}

        # 复制窗外夜间窗户灯光贴图到 dist/ 供运行时夜间渐显混合
        night_dst = dist_dir / "exterior-night.png"
        night_dst.write_bytes(raw_tex["exterior_night"].read_bytes())

        static_baked = build_desk_structure(col, root, tex_paths)
        build_lamp_assembly(col, root)
        build_acrylic_stand(col, root)
        build_interactive_peripherals(col, root)
        build_narrative_still_life(col, root, tex_paths)

        bpy.context.view_layer.update()
        lightmap_paths = bake_three_time_lightmaps(static_baked, dist_dir, size=512, samples=16)

        bpy.ops.file.pack_all()
        bpy.ops.object.select_all(action="DESELECT")
        for ob in col.objects:
            ob.hide_viewport = False
            ob.hide_render = False
            ob.select_set(True)

        bpy.ops.export_scene.gltf(
            filepath=str(raw_glb_path),
            export_format="GLB",
            use_selection=True,
            export_yup=True,
            export_apply=True,
            export_texcoords=True,
            export_normals=True,
            export_tangents=False,
            export_materials="EXPORT",
            export_image_format="AUTO",
            export_cameras=False,
            export_lights=False,
            export_animations=False,
            export_draco_mesh_compression_enable=False,
            export_meshopt_compression_enable=False,
        )

    manifest = {
        "manifestVersion": 1,
        "sceneId": "desk-2009",
        "units": "meters",
        "anchors": {
            "phone": "Desk_Phone_Anchor",
            "acrylicPanel": "Desk_AcrylicPanel_Anchor",
            "lampLight": "Desk_Lamp_LightAnchor",
        },
        "interactiveNodes": {
            "lampSwitch": "Desk_Lamp_Switch",
            "lampArmLower": "Desk_Lamp_ArmLower",
            "lampHead": "Desk_Lamp_Head",
            "lampBulb": "Desk_Lamp_Bulb",
            "usbCable": "Desk_Prop_UsbCable",
            "headset": "Desk_Prop_Headset",
            "webcam": "Desk_Prop_Webcam",
            "webcamLed": "Desk_Prop_WebcamLed",
            "sdCases": ["Desk_Prop_SdCase_1", "Desk_Prop_SdCase_2", "Desk_Prop_SdCase_3"],
            "exteriorBackdrop": "Desk_ExteriorBackdrop",
            "windowGlass": "Desk_WindowGlass",
        },
        "lightmaps": {k: v.name for k, v in lightmap_paths.items()},
        "exteriorNightTexture": "exterior-night.png",
    }
    manifest_path.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"[assets-scene] Exported {raw_glb_path} and 3 lightmaps to {dist_dir}")


if __name__ == "__main__":
    main()
