#!/usr/bin/env python3
# SPDX-FileCopyrightText: 2026 IceTeacher
# SPDX-License-Identifier: GPL-3.0-or-later
"""2009 靠窗书桌可交互拟物道具与叙事静物 Blender 建模模块。"""

import math
import bpy
import bmesh
from mathutils import Euler, Matrix, Vector


def _link_obj(ob: bpy.types.Object, col: bpy.types.Collection, parent: bpy.types.Object | None = None) -> None:
    for c in list(ob.users_collection):
        c.objects.unlink(ob)
    col.objects.link(ob)
    if parent is not None:
        ob.parent = parent


def make_pbr_material(
    name: str,
    color: tuple[float, float, float],
    roughness: float = 0.45,
    metallic: float = 0.0,
    transmission: float = 0.0,
    emission: tuple[float, float, float] | None = None,
    emission_strength: float = 0.0,
    image_path: str | None = None,
    rough_path: str | None = None,
) -> bpy.types.Material:
    """构建标准 Principled BSDF 材质（兼容 glTF 2.0 导出）。"""
    mat = bpy.data.materials.new(name)
    nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Transmission Weight"].default_value = transmission
    if emission is not None and emission_strength > 0.0:
        bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    if image_path:
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = bpy.data.images.load(str(image_path), check_existing=True)
        tex.image.colorspace_settings.name = "sRGB"
        tex.extension = "CLIP"
        nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    if rough_path:
        rtex = nt.nodes.new("ShaderNodeTexImage")
        rtex.image = bpy.data.images.load(str(rough_path), check_existing=True)
        rtex.image.colorspace_settings.name = "Non-Color"
        nt.links.new(rtex.outputs["Color"], bsdf.inputs["Roughness"])
    return mat


def _make_mesh_object(name: str, bm: bmesh.types.BMesh, col: bpy.types.Collection, mat: bpy.types.Material,
                      smooth: bool = True, parent: bpy.types.Object | None = None) -> bpy.types.Object:
    me = bpy.data.meshes.new(f"{name}_Mesh")
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    for f in bm.faces:
        f.smooth = smooth
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    ob.data.materials.append(mat)
    _link_obj(ob, col, parent=parent)
    return ob


def _assign_top_planar_uv(ob: bpy.types.Object, x0: float, x1: float, y0: float, y1: float) -> None:
    me = ob.data
    bm = bmesh.new()
    bm.from_mesh(me)
    uv = bm.loops.layers.uv.active or bm.loops.layers.uv.new("UVMap")
    dx = max(1e-6, x1 - x0)
    dy = max(1e-6, y1 - y0)
    for f in bm.faces:
        for l in f.loops:
            u = min(max((l.vert.co.x - x0) / dx, 0.0), 1.0)
            v = min(max((l.vert.co.y - y0) / dy, 0.0), 1.0)
            l[uv].uv = (u, v)
    bm.to_mesh(me)
    bm.free()


def build_lamp_assembly(col: bpy.types.Collection, root: bpy.types.Object) -> list[bpy.types.Object]:
    """构建可调灯臂与开关的 2009 经典折臂台灯（枢轴对齐关节，便于交互转动）。"""
    m_metal = make_pbr_material("M_Desk_LampMetal", (0.14, 0.145, 0.155), roughness=0.28, metallic=0.82)
    m_shade = make_pbr_material("M_Desk_LampShade", (0.16, 0.17, 0.18), roughness=0.32, metallic=0.45)
    m_switch = make_pbr_material("M_Desk_LampSwitch", (0.72, 0.42, 0.24), roughness=0.24, metallic=0.75)
    m_bulb = make_pbr_material(
        "M_Desk_LampBulb",
        (1.0, 0.88, 0.68),
        roughness=0.18,
        emission=(1.0, 0.78, 0.45),
        emission_strength=1.5,
    )

    objs: list[bpy.types.Object] = []
    bx, by = 0.47, 0.20

    # 底座
    bm_base = bmesh.new()
    bmesh.ops.create_cone(bm_base, cap_ends=True, cap_tris=False, segments=32, radius1=0.078, radius2=0.072, depth=0.018)
    bmesh.ops.translate(bm_base, verts=bm_base.verts, vec=(0, 0, 0.009))
    ob_base = _make_mesh_object("Desk_Lamp_Base", bm_base, col, m_metal, parent=root)
    ob_base.location = (bx, by, 0.0)
    objs.append(ob_base)

    # 实体开关按钮
    bm_sw = bmesh.new()
    bmesh.ops.create_cube(bm_sw, size=1.0)
    bmesh.ops.scale(bm_sw, verts=bm_sw.verts, vec=(0.018, 0.012, 0.008))
    ob_sw = _make_mesh_object("Desk_Lamp_Switch", bm_sw, col, m_switch, smooth=False, parent=ob_base)
    ob_sw.location = (-0.025, -0.042, 0.019)
    objs.append(ob_sw)

    # 下灯臂（绕基座顶部旋转）
    bm_low = bmesh.new()
    for sx in (-0.010, 0.010):
        part = bmesh.new()
        bmesh.ops.create_cube(part, size=1.0)
        bmesh.ops.scale(part, verts=part.verts, vec=(0.007, 0.009, 0.23))
        bmesh.ops.translate(part, verts=part.verts, vec=(sx, 0.0, 0.115))
        me_tmp = bpy.data.meshes.new("_tmp_arm")
        part.to_mesh(me_tmp)
        part.free()
        bm_low.from_mesh(me_tmp)
        bpy.data.meshes.remove(me_tmp)
    ob_low = _make_mesh_object("Desk_Lamp_ArmLower", bm_low, col, m_metal, smooth=False, parent=ob_base)
    ob_low.location = (0.0, 0.015, 0.018)
    ob_low.rotation_euler = Euler((math.radians(-16), 0.0, math.radians(24)), "XYZ")
    objs.append(ob_low)

    # 上灯臂（连接下臂肘部，前伸指向书桌中心）
    bm_up = bmesh.new()
    bmesh.ops.create_cube(bm_up, size=1.0)
    bmesh.ops.scale(bm_up, verts=bm_up.verts, vec=(0.010, 0.25, 0.010))
    bmesh.ops.translate(bm_up, verts=bm_up.verts, vec=(0.0, -0.125, 0.0))
    ob_up = _make_mesh_object("Desk_Lamp_ArmUpper", bm_up, col, m_metal, smooth=False, parent=ob_low)
    ob_up.location = (0.0, 0.0, 0.23)
    ob_up.rotation_euler = Euler((math.radians(-12), 0.0, 0.0), "XYZ")
    objs.append(ob_up)

    # 灯罩 + 灯头 + 聚光灯锚点
    bm_head = bmesh.new()
    bmesh.ops.create_cone(bm_head, cap_ends=True, cap_tris=False, segments=32, radius1=0.068, radius2=0.022, depth=0.095)
    bmesh.ops.translate(bm_head, verts=bm_head.verts, vec=(0.0, 0.0, -0.045))
    ob_head = _make_mesh_object("Desk_Lamp_Head", bm_head, col, m_shade, parent=ob_up)
    ob_head.location = (0.0, -0.245, -0.01)
    ob_head.rotation_euler = Euler((math.radians(18), math.radians(-10), 0.0), "XYZ")
    objs.append(ob_head)

    bm_bulb = bmesh.new()
    bmesh.ops.create_uvsphere(bm_bulb, u_segments=16, v_segments=12, radius=0.022)
    ob_bulb = _make_mesh_object("Desk_Lamp_Bulb", bm_bulb, col, m_bulb, parent=ob_head)
    ob_bulb.location = (0.0, 0.0, -0.062)
    objs.append(ob_bulb)

    anchor = bpy.data.objects.new("Desk_Lamp_LightAnchor", None)
    anchor.empty_display_type = "PLAIN_AXES"
    anchor.empty_display_size = 0.02
    _link_obj(anchor, col, parent=ob_head)
    anchor.location = (0.0, 0.0, -0.085)
    objs.append(anchor)
    return objs


def build_acrylic_stand(col: bpy.types.Collection, root: bpy.types.Object) -> list[bpy.types.Object]:
    """构建书桌右后方 2009 数码卖场风格磨砂亚克力立牌及 uikit 锚点。"""
    m_base = make_pbr_material("M_Desk_AcrylicBase", (0.68, 0.70, 0.73), roughness=0.25, metallic=0.88)
    m_acrylic = make_pbr_material("M_Desk_FrostedAcrylic", (0.86, 0.90, 0.95), roughness=0.22, metallic=0.0, transmission=0.65)
    m_acrylic.surface_render_method = "BLENDED"

    stand = bpy.data.objects.new("Desk_AcrylicStand", None)
    stand.empty_display_type = "PLAIN_AXES"
    stand.empty_display_size = 0.02
    _link_obj(stand, col, parent=root)
    stand.location = (0.29, 0.14, 0.0)
    stand.rotation_euler = Euler((0.0, 0.0, math.radians(-24.0)), "XYZ")

    bm_foot = bmesh.new()
    bmesh.ops.create_cube(bm_foot, size=1.0)
    bmesh.ops.scale(bm_foot, verts=bm_foot.verts, vec=(0.245, 0.058, 0.012))
    bmesh.ops.translate(bm_foot, verts=bm_foot.verts, vec=(0.0, 0.0, 0.006))
    ob_foot = _make_mesh_object("Desk_AcrylicStand_Base", bm_foot, col, m_base, smooth=False, parent=stand)

    tilt = math.radians(12.0)
    plate_h = 0.172
    bm_plate = bmesh.new()
    bmesh.ops.create_cube(bm_plate, size=1.0)
    bmesh.ops.scale(bm_plate, verts=bm_plate.verts, vec=(0.245, 0.007, plate_h))
    bmesh.ops.translate(bm_plate, verts=bm_plate.verts, vec=(0.0, 0.0, plate_h * 0.5))
    ob_plate = _make_mesh_object("Desk_AcrylicStand_Plate", bm_plate, col, m_acrylic, smooth=False, parent=stand)
    ob_plate.location = (0.0, 0.0, 0.010)
    ob_plate.rotation_euler = Euler((-tilt, 0.0, 0.0), "XYZ")
    ob_plate.visible_shadow = False

    # Why: 父节点 ob_plate 在 glTF export_yup=True 下已映射为 +X 右、+Y 沿板面向上、+Z 垂直板面朝向用户，零相对旋转即可贴合。
    ui_anchor = bpy.data.objects.new("Desk_AcrylicPanel_Anchor", None)
    ui_anchor.empty_display_type = "PLAIN_AXES"
    ui_anchor.empty_display_size = 0.025
    _link_obj(ui_anchor, col, parent=ob_plate)
    ui_anchor.location = (0.0, -0.005, plate_h * 0.5)
    ui_anchor.rotation_euler = Euler((0.0, 0.0, 0.0), "XYZ")
    return [stand, ob_foot, ob_plate, ui_anchor]


def build_interactive_peripherals(col: bpy.types.Collection, root: bpy.types.Object) -> list[bpy.types.Object]:
    """构建 SD 卡套、USB 充电线、白色有线耳机与 2009 款 USB 摄像头道具。"""
    objs: list[bpy.types.Object] = []

    # 3 个 SD 卡套
    case_colors = [(0.16, 0.18, 0.22), (0.14, 0.34, 0.52), (0.62, 0.30, 0.16)]
    for idx, col_rgb in enumerate(case_colors, 1):
        mat_sd = make_pbr_material(f"M_Desk_SdCase_{idx}", col_rgb, roughness=0.30)
        bm_sd = bmesh.new()
        bmesh.ops.create_cube(bm_sd, size=1.0)
        bmesh.ops.scale(bm_sd, verts=bm_sd.verts, vec=(0.036, 0.044, 0.005))
        bmesh.ops.translate(bm_sd, verts=bm_sd.verts, vec=(0.0, 0.0, 0.0025))
        ob_sd = _make_mesh_object(f"Desk_Prop_SdCase_{idx}", bm_sd, col, mat_sd, smooth=False, parent=root)
        ob_sd.location = (0.18 + (idx - 1) * 0.042, -0.11 + (idx % 2) * 0.015, 0.003)
        ob_sd.rotation_euler = Euler((0.0, 0.0, math.radians(-8 + idx * 7)), "XYZ")
        objs.append(ob_sd)

    # USB 线与 Micro-USB 插头
    m_usb = make_pbr_material("M_Desk_UsbWhite", (0.86, 0.85, 0.83), roughness=0.35)
    m_usb_tip = make_pbr_material("M_Desk_UsbMetal", (0.72, 0.74, 0.76), roughness=0.22, metallic=0.90)
    usb_grp = bpy.data.objects.new("Desk_Prop_UsbCable", None)
    usb_grp.empty_display_type = "PLAIN_AXES"
    _link_obj(usb_grp, col, parent=root)
    usb_grp.location = (0.14, -0.19, 0.003)

    bm_plug = bmesh.new()
    bmesh.ops.create_cube(bm_plug, size=1.0)
    bmesh.ops.scale(bm_plug, verts=bm_plug.verts, vec=(0.012, 0.022, 0.007))
    bmesh.ops.translate(bm_plug, verts=bm_plug.verts, vec=(0.0, 0.0, 0.0035))
    objs.append(_make_mesh_object("Desk_Prop_UsbPlug", bm_plug, col, m_usb, smooth=False, parent=usb_grp))

    bm_tip = bmesh.new()
    bmesh.ops.create_cube(bm_tip, size=1.0)
    bmesh.ops.scale(bm_tip, verts=bm_tip.verts, vec=(0.0075, 0.007, 0.003))
    bmesh.ops.translate(bm_tip, verts=bm_tip.verts, vec=(0.0, 0.014, 0.0035))
    objs.append(_make_mesh_object("Desk_Prop_UsbTip", bm_tip, col, m_usb_tip, smooth=False, parent=usb_grp))

    curve_data = bpy.data.curves.new("UsbWire_Curve", "CURVE")
    curve_data.dimensions = "3D"
    curve_data.bevel_depth = 0.0018
    curve_data.bevel_resolution = 2
    sp = curve_data.splines.new("BEZIER")
    pts_usb = [(0.0, -0.010, 0.002), (0.04, -0.045, 0.002), (0.13, 0.015, 0.002), (0.24, 0.14, 0.002)]
    sp.bezier_points.add(len(pts_usb) - 1)
    for bp, pt in zip(sp.bezier_points, pts_usb):
        bp.co = pt
        bp.handle_left_type = "AUTO"
        bp.handle_right_type = "AUTO"
    ob_wire = bpy.data.objects.new("Desk_Prop_UsbWire", curve_data)
    ob_wire.data.materials.append(m_usb)
    _link_obj(ob_wire, col, parent=usb_grp)
    objs.extend([usb_grp, ob_wire])

    # 白色有线耳机
    m_hs = make_pbr_material("M_Desk_HeadsetWhite", (0.90, 0.89, 0.87), roughness=0.25)
    hs_grp = bpy.data.objects.new("Desk_Prop_Headset", None)
    hs_grp.empty_display_type = "PLAIN_AXES"
    _link_obj(hs_grp, col, parent=root)
    hs_grp.location = (-0.17, -0.10, 0.003)

    hs_curve = bpy.data.curves.new("HeadsetWire_Curve", "CURVE")
    hs_curve.dimensions = "3D"
    hs_curve.bevel_depth = 0.0013
    hs_curve.bevel_resolution = 2
    hs_sp = hs_curve.splines.new("BEZIER")
    loop_pts = [
        (0.055 * math.cos(a), 0.042 * math.sin(a), 0.0015 + 0.0005 * math.sin(a * 2))
        for a in [i * math.pi / 4 for i in range(9)]
    ]
    hs_sp.bezier_points.add(len(loop_pts) - 1)
    for bp, pt in zip(hs_sp.bezier_points, loop_pts):
        bp.co = pt
        bp.handle_left_type = "AUTO"
        bp.handle_right_type = "AUTO"
    ob_hs_wire = bpy.data.objects.new("Desk_Prop_HeadsetWire", hs_curve)
    ob_hs_wire.data.materials.append(m_hs)
    _link_obj(ob_hs_wire, col, parent=hs_grp)
    for bud_idx, bx in enumerate((-0.022, 0.024)):
        bm_bud = bmesh.new()
        bmesh.ops.create_uvsphere(bm_bud, u_segments=12, v_segments=8, radius=0.0065)
        bmesh.ops.scale(bm_bud, verts=bm_bud.verts, vec=(1.0, 1.3, 0.9))
        ob_bud = _make_mesh_object(f"Desk_Prop_Earbud_{bud_idx}", bm_bud, col, m_hs, parent=hs_grp)
        ob_bud.location = (bx, 0.032, 0.006)
        objs.append(ob_bud)
    objs.extend([hs_grp, ob_hs_wire])

    # 2009 款 USB 摄像头
    m_cam_body = make_pbr_material("M_Desk_WebcamBody", (0.14, 0.15, 0.17), roughness=0.28, metallic=0.35)
    m_cam_lens = make_pbr_material("M_Desk_WebcamLens", (0.04, 0.06, 0.12), roughness=0.08, metallic=0.2)
    m_cam_led = make_pbr_material("M_Desk_WebcamLed", (0.2, 0.9, 0.45), roughness=0.2, emission=(0.2, 0.95, 0.45), emission_strength=0.4)

    cam_grp = bpy.data.objects.new("Desk_Prop_Webcam", None)
    cam_grp.empty_display_type = "PLAIN_AXES"
    _link_obj(cam_grp, col, parent=root)
    cam_grp.location = (0.29, -0.22, 0.0)
    cam_grp.rotation_euler = Euler((0.0, 0.0, math.radians(-20.0)), "XYZ")

    bm_cb = bmesh.new()
    bmesh.ops.create_cone(bm_cb, cap_ends=True, cap_tris=False, segments=20, radius1=0.026, radius2=0.020, depth=0.010)
    bmesh.ops.translate(bm_cb, verts=bm_cb.verts, vec=(0, 0, 0.005))
    objs.append(_make_mesh_object("Desk_Prop_WebcamFoot", bm_cb, col, m_cam_body, parent=cam_grp))

    bm_ch = bmesh.new()
    bmesh.ops.create_uvsphere(bm_ch, u_segments=20, v_segments=14, radius=0.021)
    ob_ch = _make_mesh_object("Desk_Prop_WebcamHead", bm_ch, col, m_cam_body, parent=cam_grp)
    ob_ch.location = (0.0, 0.0, 0.030)
    objs.append(ob_ch)

    bm_cl = bmesh.new()
    bmesh.ops.create_cone(bm_cl, cap_ends=True, cap_tris=False, segments=18, radius1=0.009, radius2=0.009, depth=0.005)
    bmesh.ops.rotate(bm_cl, verts=bm_cl.verts, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi * 0.5, 3, "X"))
    ob_cl = _make_mesh_object("Desk_Prop_WebcamLens", bm_cl, col, m_cam_lens, parent=ob_ch)
    ob_cl.location = (0.0, -0.020, 0.0)
    objs.append(ob_cl)

    bm_led = bmesh.new()
    bmesh.ops.create_uvsphere(bm_led, u_segments=8, v_segments=6, radius=0.0022)
    ob_led = _make_mesh_object("Desk_Prop_WebcamLed", bm_led, col, m_cam_led, parent=ob_ch)
    ob_led.location = (0.011, -0.018, 0.008)
    objs.extend([cam_grp, ob_led])
    return objs


def build_narrative_still_life(
    col: bpy.types.Collection,
    root: bpy.types.Object,
    tex_paths: dict[str, str],
) -> list[bpy.types.Object]:
    """构建 2009 台历、英语课本与词典、卡布奇诺杯碟、绿萝盆栽、笔筒与便利贴。"""
    objs: list[bpy.types.Object] = []

    # 1. 2009 年台历
    m_cal_stand = make_pbr_material("M_Desk_CalStand", (0.22, 0.20, 0.19), roughness=0.65)
    m_cal_page = make_pbr_material("M_Desk_CalPage", (1.0, 1.0, 1.0), roughness=0.72, image_path=tex_paths["calendar"])
    cal_grp = bpy.data.objects.new("Desk_Prop_Calendar2009", None)
    cal_grp.empty_display_type = "PLAIN_AXES"
    _link_obj(cal_grp, col, parent=root)
    cal_grp.location = (-0.43, 0.18, 0.0)
    cal_grp.rotation_euler = Euler((0.0, 0.0, math.radians(16.0)), "XYZ")

    bm_cal = bmesh.new()
    hw, hd, hh = 0.085, 0.048, 0.125
    v_fl = bm_cal.verts.new((-hw, -hd, 0.0))
    v_fr = bm_cal.verts.new((hw, -hd, 0.0))
    v_bl = bm_cal.verts.new((-hw, hd, 0.0))
    v_br = bm_cal.verts.new((hw, hd, 0.0))
    v_tl = bm_cal.verts.new((-hw, 0.0, hh))
    v_tr = bm_cal.verts.new((hw, 0.0, hh))
    bm_cal.faces.new([v_fl, v_fr, v_tr, v_tl])
    bm_cal.faces.new([v_fr, v_br, v_tr])
    bm_cal.faces.new([v_br, v_bl, v_tl, v_tr])
    bm_cal.faces.new([v_bl, v_fl, v_tl])
    bm_cal.faces.new([v_bl, v_br, v_fr, v_fl])
    ob_cal_base = _make_mesh_object("Desk_Prop_CalendarStand", bm_cal, col, m_cal_stand, smooth=False, parent=cal_grp)

    bm_page = bmesh.new()
    pw, ph = 0.078, 0.112
    z_bot = 0.008
    z_top = 0.008 + ph * 0.94
    # Why: 按三角形台历支架斜面方程 y(z) = -hd * (1 - z / hh) - 0.0018 严密贴合前斜坡，避免上部穿模进支架内
    y_bot = -hd * (1.0 - z_bot / hh) - 0.0018
    y_top = -hd * (1.0 - z_top / hh) - 0.0018
    p0 = bm_page.verts.new((-pw, y_bot, z_bot))
    p1 = bm_page.verts.new((pw, y_bot, z_bot))
    p2 = bm_page.verts.new((pw, y_top, z_top))
    p3 = bm_page.verts.new((-pw, y_top, z_top))
    f_pg = bm_page.faces.new([p0, p1, p2, p3])
    uv_pg = bm_page.loops.layers.uv.new("UVMap")
    uvs_pg = [(0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0)]
    for loop, uv_val in zip(f_pg.loops, uvs_pg):
        loop[uv_pg].uv = uv_val
    ob_page = _make_mesh_object("Desk_Prop_CalendarPage", bm_page, col, m_cal_page, smooth=False, parent=cal_grp)
    objs.extend([cal_grp, ob_cal_base, ob_page])

    # 2. 摊开的英语课本
    m_book = make_pbr_material("M_Desk_Textbook", (1.0, 1.0, 1.0), roughness=0.82, image_path=tex_paths["textbook"])
    bw, bd, bh = 0.31, 0.21, 0.016
    bm_book = bmesh.new()
    bmesh.ops.create_cube(bm_book, size=1.0)
    bmesh.ops.scale(bm_book, verts=bm_book.verts, vec=(bw, bd, bh))
    bmesh.ops.translate(bm_book, verts=bm_book.verts, vec=(0.0, 0.0, bh * 0.5))
    ob_book = _make_mesh_object("Desk_Prop_Textbook", bm_book, col, m_book, smooth=False, parent=root)
    _assign_top_planar_uv(ob_book, -bw * 0.5, bw * 0.5, -bd * 0.5, bd * 0.5)
    ob_book.location = (-0.12, 0.16, 0.0)
    ob_book.rotation_euler = Euler((0.0, 0.0, math.radians(-5.0)), "XYZ")
    objs.append(ob_book)

    # 3. 新英汉词典
    m_dict = make_pbr_material("M_Desk_Dictionary", (1.0, 1.0, 1.0), roughness=0.55, image_path=tex_paths["dictionary"])
    bm_dict = bmesh.new()
    dw, dd, dh = 0.135, 0.19, 0.042
    bmesh.ops.create_cube(bm_dict, size=1.0)
    bmesh.ops.scale(bm_dict, verts=bm_dict.verts, vec=(dw, dd, dh))
    bmesh.ops.translate(bm_dict, verts=bm_dict.verts, vec=(0.0, 0.0, dh * 0.5))
    ob_dict = _make_mesh_object("Desk_Prop_Dictionary", bm_dict, col, m_dict, smooth=False, parent=root)
    _assign_top_planar_uv(ob_dict, -dw * 0.5, dw * 0.5, -dd * 0.5, dd * 0.5)
    ob_dict.location = (-0.34, 0.25, 0.0)
    ob_dict.rotation_euler = Euler((0.0, 0.0, math.radians(11.0)), "XYZ")
    objs.append(ob_dict)

    # 4. 卡布奇诺咖啡杯 + 托碟
    m_ceramic = make_pbr_material("M_Desk_Ceramic", (0.94, 0.92, 0.88), roughness=0.14)
    m_foam = make_pbr_material("M_Desk_CoffeeFoam", (1.0, 1.0, 1.0), roughness=0.45, image_path=tex_paths["coffee"])
    cup_grp = bpy.data.objects.new("Desk_Prop_CoffeeCup", None)
    cup_grp.empty_display_type = "PLAIN_AXES"
    _link_obj(cup_grp, col, parent=root)
    cup_grp.location = (-0.40, -0.07, 0.0)

    bm_saucer = bmesh.new()
    bmesh.ops.create_cone(bm_saucer, cap_ends=True, cap_tris=False, segments=28, radius1=0.050, radius2=0.072, depth=0.012)
    bmesh.ops.translate(bm_saucer, verts=bm_saucer.verts, vec=(0.0, 0.0, 0.006))
    objs.append(_make_mesh_object("Desk_Prop_CoffeeSaucer", bm_saucer, col, m_ceramic, parent=cup_grp))

    bm_mug = bmesh.new()
    bmesh.ops.create_cone(bm_mug, cap_ends=True, cap_tris=False, segments=28, radius1=0.034, radius2=0.044, depth=0.074)
    bmesh.ops.translate(bm_mug, verts=bm_mug.verts, vec=(0.0, 0.0, 0.045))
    objs.append(_make_mesh_object("Desk_Prop_CoffeeMug", bm_mug, col, m_ceramic, parent=cup_grp))

    bm_foam = bmesh.new()
    bmesh.ops.create_circle(bm_foam, cap_ends=True, cap_tris=False, segments=28, radius=0.040)
    bmesh.ops.translate(bm_foam, verts=bm_foam.verts, vec=(0.0, 0.0, 0.083))
    ob_foam = _make_mesh_object("Desk_Prop_CoffeeFoam", bm_foam, col, m_foam, smooth=True, parent=cup_grp)
    _assign_top_planar_uv(ob_foam, -0.040, 0.040, -0.040, 0.040)
    objs.extend([cup_grp, ob_foam])

    # 5. 绿萝小盆栽
    m_pot = make_pbr_material("M_Desk_PlantPot", (0.86, 0.84, 0.80), roughness=0.58)
    m_leaf = make_pbr_material("M_Desk_Leaf", (0.16, 0.42, 0.14), roughness=0.38)
    plant_grp = bpy.data.objects.new("Desk_Prop_PlantPot", None)
    plant_grp.empty_display_type = "PLAIN_AXES"
    _link_obj(plant_grp, col, parent=root)
    plant_grp.location = (-0.58, 0.23, 0.0)

    bm_pot = bmesh.new()
    bmesh.ops.create_cone(bm_pot, cap_ends=True, cap_tris=False, segments=20, radius1=0.036, radius2=0.048, depth=0.082)
    bmesh.ops.translate(bm_pot, verts=bm_pot.verts, vec=(0.0, 0.0, 0.041))
    objs.append(_make_mesh_object("Desk_Prop_Pot", bm_pot, col, m_pot, parent=plant_grp))
    for i in range(6):
        ang = i * math.pi / 3.0
        bm_lf = bmesh.new()
        bmesh.ops.create_uvsphere(bm_lf, u_segments=8, v_segments=6, radius=0.028)
        bmesh.ops.scale(bm_lf, verts=bm_lf.verts, vec=(0.65, 1.4, 0.12))
        ob_lf = _make_mesh_object(f"Desk_Prop_Leaf_{i}", bm_lf, col, m_leaf, parent=plant_grp)
        ob_lf.location = (0.025 * math.cos(ang), 0.025 * math.sin(ang), 0.095 + (i % 2) * 0.018)
        ob_lf.rotation_euler = Euler((math.radians(22), 0.0, ang), "XYZ")
        objs.append(ob_lf)
    objs.append(plant_grp)

    # 6. 笔筒与便利贴
    m_pen_cup = make_pbr_material("M_Desk_PenHolder", (0.22, 0.26, 0.34), roughness=0.42)
    bm_pc = bmesh.new()
    bmesh.ops.create_cone(bm_pc, cap_ends=True, cap_tris=False, segments=20, radius1=0.032, radius2=0.034, depth=0.095)
    bmesh.ops.translate(bm_pc, verts=bm_pc.verts, vec=(0.0, 0.0, 0.0475))
    ob_pc = _make_mesh_object("Desk_Prop_PenHolder", bm_pc, col, m_pen_cup, parent=root)
    ob_pc.location = (-0.54, -0.19, 0.0)
    objs.append(ob_pc)

    m_note = make_pbr_material("M_Desk_StickyNote", (0.96, 0.87, 0.38), roughness=0.78)
    bm_nt = bmesh.new()
    bmesh.ops.create_cube(bm_nt, size=1.0)
    bmesh.ops.scale(bm_nt, verts=bm_nt.verts, vec=(0.075, 0.075, 0.008))
    bmesh.ops.translate(bm_nt, verts=bm_nt.verts, vec=(0.0, 0.0, 0.004))
    ob_nt = _make_mesh_object("Desk_Prop_StickyNotes", bm_nt, col, m_note, smooth=False, parent=root)
    ob_nt.location = (-0.28, -0.23, 0.0)
    ob_nt.rotation_euler = Euler((0.0, 0.0, math.radians(-14.0)), "XYZ")
    objs.append(ob_nt)

    return objs
