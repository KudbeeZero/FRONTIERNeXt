"""Render an independent SVG view of balanced DNA profiles and the capped curve."""

from __future__ import annotations

from pathlib import Path

from genesis_math import BASE_PROFILES, TRAIT_ORDER, modifier_basis_points


ROOT = Path(__file__).resolve().parent
WIDTH, HEIGHT = 1360, 760


def _color(value: int) -> str:
    # Muted Frontier-style blue-gray through restrained teal; no neon glow.
    stops = ((10, (40, 57, 72)), (50, (57, 78, 89)), (90, (46, 112, 111)))
    left, right = (stops[0], stops[1]) if value <= 50 else (stops[1], stops[2])
    ratio = (value - left[0]) / (right[0] - left[0])
    channels = [round(a + (b - a) * ratio) for a, b in zip(left[1], right[1])]
    return "#" + "".join(f"{channel:02x}" for channel in channels)


def render() -> Path:
    out = [
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{WIDTH}" height="{HEIGHT}" viewBox="0 0 {WIDTH} {HEIGHT}">',
        "<title>Commander Genesis v1 balanced archetypes and diminishing returns</title>",
        "<desc>Five ten-trait profiles each total 500 points. A bounded concave curve maps trait scores from 10 to 90 to minus or plus eight percent.</desc>",
        '<rect width="100%" height="100%" fill="#101820"/>',
        '<text x="48" y="58" fill="#e4eaec" font-family="Segoe UI,Arial" font-size="26" font-weight="600">COMMANDER GENESIS / DNA v1</text>',
        '<text x="48" y="88" fill="#a8b6bb" font-family="Segoe UI,Arial" font-size="14">Balanced 500-point archetypes · deterministic seed · bounded diminishing returns · modifiers inactive</text>',
        '<text x="48" y="136" fill="#dbe3e5" font-family="Segoe UI,Arial" font-size="18" font-weight="600">Archetype profiles</text>',
    ]

    x0, y0, cell_w, cell_h = 108, 176, 72, 68
    for col, trait in enumerate(TRAIT_ORDER):
        x = x0 + col * cell_w
        out.append(f'<text x="{x + cell_w/2}" y="160" text-anchor="middle" fill="#bdc9cc" font-family="Segoe UI,Arial" font-size="13">{trait}</text>')
    labels = (("SENTINEL / GUARDIAN", "sentinel"), ("PHANTOM", "phantom"), ("REAPER", "reaper"), ("ARCHITECT", "architect"), ("DIPLOMAT", "diplomat"))
    for row, (label, archetype) in enumerate(labels):
        y = y0 + row * cell_h
        out.append(f'<text x="48" y="{y + 39}" fill="#dbe3e5" font-family="Segoe UI,Arial" font-size="13">{label}</text>')
        profile = BASE_PROFILES[archetype]
        for col, score in enumerate(profile):
            x = x0 + col * cell_w
            out.append(f'<rect x="{x}" y="{y}" width="{cell_w-4}" height="54" rx="5" fill="{_color(score)}" stroke="#21323b"/>')
            text_color = "#f0f4f4" if score < 60 else "#071a1c"
            out.append(f'<text x="{x + (cell_w-4)/2}" y="{y + 34}" text-anchor="middle" fill="{text_color}" font-family="Segoe UI,Arial" font-size="16" font-weight="600">{score}</text>')
        out.append(f'<text x="{x0 + len(TRAIT_ORDER)*cell_w + 10}" y="{y + 34}" fill="#90aaa9" font-family="Segoe UI,Arial" font-size="12">Σ 500</text>')

    # Legend
    legend_x, legend_y = 108, 544
    for i, score in enumerate((10, 30, 50, 70, 90)):
        x = legend_x + i * 90
        out.append(f'<rect x="{x}" y="{legend_y}" width="64" height="16" rx="3" fill="{_color(score)}"/>')
        out.append(f'<text x="{x + 32}" y="{legend_y + 36}" text-anchor="middle" fill="#a8b6bb" font-family="Segoe UI,Arial" font-size="12">{score}</text>')

    # Curve panel
    panel_x, panel_y, panel_w, panel_h = 930, 150, 380, 430
    out.extend([
        f'<rect x="{panel_x}" y="{panel_y}" width="{panel_w}" height="{panel_h}" rx="10" fill="#16232b" stroke="#31444d"/>',
        f'<text x="{panel_x + 24}" y="{panel_y + 34}" fill="#e4eaec" font-family="Segoe UI,Arial" font-size="17" font-weight="600">DNA-only modifier curve</text>',
        f'<text x="{panel_x + 24}" y="{panel_y + 58}" fill="#a8b6bb" font-family="Segoe UI,Arial" font-size="12">−800 to +800 bp · equal 10-point gains shrink</text>',
    ])
    gx0, gy0 = panel_x + 44, panel_y + 348
    gw, gh = 292, 250
    out.append(f'<line x1="{gx0}" y1="{gy0 - gh}" x2="{gx0}" y2="{gy0}" stroke="#70858b"/>')
    out.append(f'<line x1="{gx0}" y1="{gy0}" x2="{gx0 + gw}" y2="{gy0}" stroke="#70858b"/>')
    center_y = gy0 - gh / 2
    out.append(f'<line x1="{gx0}" y1="{center_y}" x2="{gx0 + gw}" y2="{center_y}" stroke="#455a62" stroke-dasharray="4 5"/>')
    points = []
    for score in range(10, 91):
        x = gx0 + (score - 10) / 80 * gw
        bp = modifier_basis_points(score)
        y = center_y - bp / 800 * (gh / 2)
        points.append(f"{x:.2f},{y:.2f}")
    out.append(f'<polyline points="{" ".join(points)}" fill="none" stroke="#75b6ad" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>')
    for score in (10, 50, 90):
        x = gx0 + (score - 10) / 80 * gw
        bp = modifier_basis_points(score)
        y = center_y - bp / 800 * (gh / 2)
        out.append(f'<circle cx="{x:.2f}" cy="{y:.2f}" r="4" fill="#d8e6e3"/>')
        out.append(f'<text x="{x:.2f}" y="{gy0 + 22}" text-anchor="middle" fill="#a8b6bb" font-family="Segoe UI,Arial" font-size="12">{score}</text>')
    out.append(f'<text x="{gx0 - 7}" y="{gy0 - gh + 5}" text-anchor="end" fill="#a8b6bb" font-family="Segoe UI,Arial" font-size="12">+8%</text>')
    out.append(f'<text x="{gx0 - 7}" y="{center_y + 4}" text-anchor="end" fill="#a8b6bb" font-family="Segoe UI,Arial" font-size="12">0</text>')
    out.append(f'<text x="{gx0 - 7}" y="{gy0 + 5}" text-anchor="end" fill="#a8b6bb" font-family="Segoe UI,Arial" font-size="12">−8%</text>')
    out.extend([
        '<text x="48" y="694" fill="#90aaa9" font-family="Segoe UI,Arial" font-size="13">Guardian is a Sentinel alias. Archetype bias sum = 0. Original DNA sum = 500.</text>',
        '</svg>',
    ])
    path = ROOT / "DNA_ARCHETYPES_AND_MODIFIERS.svg"
    path.write_text("\n".join(out) + "\n", encoding="utf-8")
    return path


if __name__ == "__main__":
    print(render().name)
