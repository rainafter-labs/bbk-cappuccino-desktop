#!/usr/bin/env python3
# SPDX-FileCopyrightText: 2026 IceTeacher
# SPDX-License-Identifier: GPL-3.0-or-later
"""2009 靠窗书桌场景程序化与仿古自绘纹理生成模块（无版权扫描与 NC/ND 素材）。"""

from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFont


def _find_font(size: int, prefer_cjk: bool = False) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    """按需查找系统可用的开源字体（Noto Sans CJK / Liberation / DejaVu）。"""
    cjk_paths = [
        "/usr/share/fonts/noto-cjk/NotoSansCJK-Bold.ttc",
        "/usr/share/fonts/noto-cjk/NotoSansCJK-Regular.ttc",
        "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc",
        "/usr/share/fonts/google-noto-cjk/NotoSansCJKsc-Regular.otf",
    ]
    latin_paths = [
        "/usr/share/fonts/TTF/LiberationSans-Bold.ttf",
        "/usr/share/fonts/TTF/LiberationSans-Regular.ttf",
        "/usr/share/fonts/liberation/LiberationSans-Regular.ttf",
        "/usr/share/fonts/TTF/DejaVuSans.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    ]
    candidates = (cjk_paths + latin_paths) if prefer_cjk else (latin_paths + cjk_paths)
    for fp in candidates:
        if Path(fp).is_file():
            try:
                return ImageFont.truetype(fp, size)
            except Exception:
                continue
    return ImageFont.load_default()


def _generate_wood_textures(out_dir: Path) -> tuple[Path, Path]:
    """生成浅色微磨损木纹桌面漫反射与粗糙度贴图。"""
    w, h = 1024, 512
    rng = np.random.default_rng(20090701)
    y = np.linspace(0.0, 1.0, h, dtype=np.float32)[:, None]
    x = np.linspace(0.0, 1.0, w, dtype=np.float32)[None, :]

    warp = 0.025 * np.sin(x * 11.0 + 0.5 * np.sin(y * 14.0)) + 0.012 * np.cos(x * 29.0 + y * 9.0)
    rings = np.sin((y * 42.0 + warp * 18.0) * np.pi)
    fine = 0.5 + 0.5 * np.sin(y * 180.0 + x * 12.0 + warp * 30.0)
    grain = np.clip(0.55 + 0.25 * rings + 0.14 * (fine - 0.5) + rng.normal(0.0, 0.025, (h, w)), 0.0, 1.0)

    # 靠近桌垫中央区域模拟轻微使用磨亮包浆
    wear = np.exp(-((x - 0.5) ** 2 / 0.10 + (y - 0.62) ** 2 / 0.14))
    r = np.clip((0.76 - 0.10 * grain - 0.03 * wear) * 255.0, 0, 255).astype(np.uint8)
    g = np.clip((0.63 - 0.11 * grain - 0.03 * wear) * 255.0, 0, 255).astype(np.uint8)
    b = np.clip((0.46 - 0.10 * grain - 0.02 * wear) * 255.0, 0, 255).astype(np.uint8)

    base_path = out_dir / "T_Desk_Wood_Base.png"
    Image.fromarray(np.stack([r, g, b], axis=-1), mode="RGB").save(base_path)

    rough = np.clip((0.44 + 0.16 * grain - 0.12 * wear) * 255.0, 45, 225).astype(np.uint8)
    rough_path = out_dir / "T_Desk_Wood_Rough.png"
    Image.fromarray(rough, mode="L").resize((512, 256), Image.Resampling.BILINEAR).save(rough_path)
    return base_path, rough_path


def _generate_leather_mat_texture(out_dir: Path) -> Path:
    """生成深色皮质缝线桌垫贴图。"""
    w, h = 512, 320
    rng = np.random.default_rng(20090702)
    pebble = rng.normal(0.0, 4.5, (h, w, 1))
    arr = np.zeros((h, w, 3), dtype=np.float32)
    arr[..., 0] = 38.0
    arr[..., 1] = 35.0
    arr[..., 2] = 34.0
    arr = np.clip(arr + pebble, 18, 72).astype(np.uint8)

    img = Image.fromarray(arr, mode="RGB")
    draw = ImageDraw.Draw(img)
    pad = 12
    for x in range(pad, w - pad, 14):
        draw.line([(x, pad), (x + 7, pad)], fill=(125, 96, 70), width=2)
        draw.line([(x, h - pad), (x + 7, h - pad)], fill=(125, 96, 70), width=2)
    for y in range(pad, h - pad, 14):
        draw.line([(pad, y), (pad, y + 7)], fill=(125, 96, 70), width=2)
        draw.line([(w - pad, y), (w - pad, y + 7)], fill=(125, 96, 70), width=2)

    out_path = out_dir / "T_Desk_LeatherMat.png"
    img.save(out_path)
    return out_path


def _generate_calendar_texture(out_dir: Path) -> Path:
    """生成自绘 2009 年 7 月复古台历排版贴图。"""
    w, h = 512, 512
    img = Image.new("RGB", (w, h), (242, 236, 224))
    draw = ImageDraw.Draw(img)
    draw.rectangle([0, 0, w, 118], fill=(176, 86, 48))
    f_big = _find_font(44, prefer_cjk=True)
    f_mid = _find_font(22, prefer_cjk=True)
    f_num = _find_font(20, prefer_cjk=False)

    draw.text((34, 24), "2009", fill=(252, 245, 235), font=f_big)
    draw.text((168, 42), "JULY  ·  七月", fill=(252, 232, 210), font=f_mid)
    draw.text((36, 82), "SUMMER STUDY SCHEDULE", fill=(246, 215, 192), font=f_num)

    days = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"]
    cols_x = [46 + i * 62 for i in range(7)]
    for i, d in enumerate(days):
        draw.text((cols_x[i], 142), d, fill=(135, 62, 38) if i in (0, 6) else (72, 74, 80), font=f_num)
    draw.line([(36, 174), (w - 36, 174)], fill=(195, 185, 170), width=2)

    # 2009-07-01 为星期三 (col=3)
    col, row = 3, 0
    for day in range(1, 32):
        x = cols_x[col]
        y = 192 + row * 48
        if day == 18:
            draw.ellipse([x - 8, y - 4, x + 32, y + 30], outline=(188, 72, 42), width=3)
        color = (165, 65, 42) if col in (0, 6) else (44, 48, 56)
        draw.text((x, y), f"{day:02d}", fill=color, font=f_num)
        col += 1
        if col >= 7:
            col = 0
            row += 1

    draw.line([(36, 444), (w - 36, 444)], fill=(208, 198, 184), width=2)
    draw.text((36, 460), "Notes: English Listening & Cappuccino Break", fill=(112, 102, 92), font=f_num)
    out_path = out_dir / "T_Desk_Calendar2009.png"
    img.save(out_path)
    return out_path


def _generate_study_books_textures(out_dir: Path) -> tuple[Path, Path]:
    """生成自绘仿古英语课本摊开内页与新英汉词典封面贴图。"""
    w, h = 1024, 512
    book = Image.new("RGB", (w, h), (242, 236, 222))
    draw = ImageDraw.Draw(book)
    # 装订中缝阴影渐变
    for dx in range(-28, 29):
        shade = int(242 - 42 * np.exp(-(dx * dx) / 140.0))
        draw.line([(512 + dx, 0), (512 + dx, h)], fill=(shade, shade - 6, shade - 16))

    f_hdr = _find_font(22, prefer_cjk=True)
    f_txt = _find_font(16, prefer_cjk=False)
    draw.text((48, 34), "UNIT 4  ·  EVERYDAY CONVERSATION", fill=(58, 78, 118), font=f_hdr)
    draw.line([(48, 68), (468, 68)], fill=(120, 140, 175), width=2)
    left_lines = [
        "1. Listening & Pronunciation Practice",
        "   - Good afternoon! Have you reviewed the",
        "     new vocabulary list for this week?",
        "   - Yes, I saved the audio lessons onto",
        "     my portable player by the desk lamp.",
        "",
        "2. Key Expressions:",
        "   * look forward to + noun / -ing",
        "   * take notes carefully in the margin",
        "   * keep practicing ten minutes daily",
        "",
        "   [Note] Underline stressed syllables.",
    ]
    for idx, line in enumerate(left_lines):
        draw.text((52, 92 + idx * 30), line, fill=(50, 52, 58), font=f_txt)
    draw.line([(92, 228), (340, 228)], fill=(195, 76, 54), width=2)

    draw.text((560, 34), "GRAMMAR & READING NOTES", fill=(58, 78, 118), font=f_hdr)
    draw.line([(560, 68), (976, 68)], fill=(120, 140, 175), width=2)
    right_lines = [
        "Dialogue Excerpt (Afternoon Study):",
        "A: Shall we open the window for sunlight?",
        "B: Sure, the breeze makes reading easier.",
        "",
        "Vocabulary Flashcards:",
        "  [1] acoustic  /a'ku:stik/   adj.",
        "  [2] horizon   /ha'raizn/    n.",
        "  [3] nostalgia /na'staeldza/ n.",
        "  [4] notebook  /'nautbuk/    n.",
        "",
        "Exercise: Write two short sentences below.",
    ]
    for idx, line in enumerate(right_lines):
        draw.text((564, 92 + idx * 30), line, fill=(52, 54, 60), font=f_txt)

    book_path = out_dir / "T_Desk_Textbook.png"
    book.save(book_path)

    # 词典封面
    dic = Image.new("RGB", (512, 512), (24, 64, 60))
    d_draw = ImageDraw.Draw(dic)
    d_draw.rectangle([26, 26, 486, 486], outline=(210, 174, 96), width=5)
    d_draw.rectangle([40, 40, 472, 472], outline=(180, 146, 78), width=2)
    f_dic_zh = _find_font(42, prefer_cjk=True)
    f_dic_en = _find_font(22, prefer_cjk=False)
    d_draw.text((92, 145), "新英汉词典", fill=(238, 206, 128), font=f_dic_zh)
    d_draw.text((88, 220), "NEW ENGLISH-CHINESE", fill=(224, 198, 140), font=f_dic_en)
    d_draw.text((152, 256), "DICTIONARY", fill=(224, 198, 140), font=f_dic_en)
    d_draw.text((158, 396), "STUDENT EDITION", fill=(186, 174, 142), font=f_dic_en)
    dic_path = out_dir / "T_Desk_Dictionary.png"
    dic.save(dic_path)
    return book_path, dic_path


def _generate_coffee_and_exterior_textures(out_dir: Path) -> tuple[Path, Path, Path]:
    """生成卡布奇诺咖啡拉花与窗外 2.5D 居民楼/天际线（日间 + 夜间灯窗）贴图。"""
    # 卡布奇诺拉花
    size = 512
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32)
    nx = (xx - size * 0.5) / (size * 0.5)
    ny = (yy - size * 0.5) / (size * 0.5)
    rr = np.sqrt(nx * nx + ny * ny)
    heart = np.sqrt((nx * 1.15) ** 2 + (ny + 0.14 - 0.35 * np.abs(nx)) ** 2)
    foam = np.clip(1.0 - np.maximum(0.0, (heart - 0.36) * 8.0), 0.0, 1.0)
    rim_ring = np.clip(1.0 - np.abs(rr - 0.72) * 5.0, 0.0, 1.0) * 0.45
    blend = np.clip(foam + rim_ring * (1.0 - foam), 0.0, 1.0)

    c_r = np.clip((108 + blend * 134), 0, 255).astype(np.uint8)
    c_g = np.clip((64 + blend * 164), 0, 255).astype(np.uint8)
    c_b = np.clip((38 + blend * 168), 0, 255).astype(np.uint8)
    coffee_path = out_dir / "T_Desk_Cappuccino.png"
    Image.fromarray(np.stack([c_r, c_g, c_b], axis=-1), mode="RGB").save(coffee_path)

    # 窗外城市居民楼：漫反射基色（剪影）与夜间发光窗口掩膜
    w, h = 1024, 512
    sky = Image.new("RGB", (w, h), (156, 186, 224))
    night_emit = Image.new("RGB", (w, h), (0, 0, 0))
    s_draw = ImageDraw.Draw(sky)
    n_draw = ImageDraw.Draw(night_emit)

    for y in range(h):
        t = y / max(1, h - 1)
        col = (int(128 + 86 * t), int(166 + 64 * t), int(218 + 26 * t))
        s_draw.line([(0, y), (w, y)], fill=col)

    rng = np.random.default_rng(20090703)
    buildings = [
        (30, 180, 150, h, (118, 126, 138)),
        (170, 120, 295, h, (104, 114, 128)),
        (320, 210, 470, h, (124, 128, 134)),
        (490, 140, 645, h, (98, 108, 124)),
        (670, 195, 825, h, (116, 122, 132)),
        (845, 130, 990, h, (102, 112, 126)),
    ]
    for x0, y0, x1, y1, bcol in buildings:
        s_draw.rectangle([x0, y0, x1, y1], fill=bcol)
        for wy in range(y0 + 18, y1 - 24, 24):
            for wx in range(x0 + 14, x1 - 18, 22):
                s_draw.rectangle([wx, wy, wx + 10, wy + 13], fill=(76, 92, 110))
                if rng.random() < 0.42:
                    warm = (255, 216, 142) if rng.random() < 0.78 else (158, 214, 255)
                    n_draw.rectangle([wx, wy, wx + 10, wy + 13], fill=warm)

    day_sky_path = out_dir / "T_Desk_Exterior_Day.png"
    night_sky_path = out_dir / "T_Desk_Exterior_NightEmit.png"
    sky.save(day_sky_path)
    night_emit.save(night_sky_path)
    return coffee_path, day_sky_path, night_sky_path


def generate_all_desk_textures(out_dir: Path) -> dict[str, Path]:
    """统一生成 2009 靠窗书桌全部所需纹理文件并回传路径字典。"""
    out_dir.mkdir(parents=True, exist_ok=True)
    wood_base, wood_rough = _generate_wood_textures(out_dir)
    mat_tex = _generate_leather_mat_texture(out_dir)
    cal_tex = _generate_calendar_texture(out_dir)
    book_tex, dict_tex = _generate_study_books_textures(out_dir)
    coffee_tex, ext_day, ext_night = _generate_coffee_and_exterior_textures(out_dir)
    return {
        "wood_base": wood_base,
        "wood_rough": wood_rough,
        "leather_mat": mat_tex,
        "calendar": cal_tex,
        "textbook": book_tex,
        "dictionary": dict_tex,
        "coffee": coffee_tex,
        "exterior_day": ext_day,
        "exterior_night": ext_night,
    }
