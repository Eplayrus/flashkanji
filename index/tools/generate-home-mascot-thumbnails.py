"""Generate small, full-body Home WebP variants; original mascot files stay untouched.

Run from index/: python tools/generate-home-mascot-thumbnails.py
Requires Pillow with WebP support. Output paths mirror source paths below
public/assets/mascots/home/. The standard Eva Room/Shop must keep originals.
"""
from __future__ import annotations

import hashlib
import json
from pathlib import Path
from PIL import Image, ImageChops, ImageStat

ROOT = Path(__file__).resolve().parents[1]
PUBLIC = ROOT / "public"
SOURCE = PUBLIC / "assets" / "mascots"
DEST = SOURCE / "home"
REPORT = ROOT / "tmp" / "home-mascot-thumbnails-report.json"
MAX_WIDTH, MAX_HEIGHT = 480, 720
QUALITY = 82
METHOD = 2


def digest(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def path_below(path: Path, parent: Path) -> bool:
    return path.resolve().is_relative_to(parent.resolve())


def make_thumbnail(source: Path) -> dict:
    relative = source.relative_to(SOURCE)
    target = DEST / relative
    if not path_below(source, SOURCE) or not path_below(target, DEST) or source.resolve() == target.resolve():
        raise ValueError(f"Unsafe source or output path: {relative}")
    original_hash = digest(source)
    target.parent.mkdir(parents=True, exist_ok=True)
    with Image.open(source) as incoming:
        if getattr(incoming, "n_frames", 1) != 1:
            raise ValueError(f"Animated source requires separate treatment: {relative}")
        original_size = incoming.size
        scaled = incoming.convert("RGBA")
        scaled.thumbnail((MAX_WIDTH, MAX_HEIGHT), Image.Resampling.LANCZOS)
        resized_size = scaled.size
        expected_ratio = original_size[0] / original_size[1]
        if abs(resized_size[0] - resized_size[1] * expected_ratio) > max(1.0, expected_ratio):
            raise ValueError(f"Aspect ratio unexpectedly changed: {relative}")
        scaled.save(target, format="WEBP", quality=QUALITY, method=METHOD, alpha_quality=100, exact=True)
        with Image.open(target) as written:
            actual = written.convert("RGBA")
            if actual.size != resized_size:
                raise ValueError(f"Output dimensions unexpectedly changed: {relative}")
            alpha_error = ImageChops.difference(scaled.getchannel("A"), actual.getchannel("A"))
            alpha_max_error = alpha_error.getextrema()[1]
            if alpha_max_error != 0:
                raise ValueError(f"WebP alpha differs from resized source: {relative}")
            # Measure visible colors including anti-aliased edges against dark/light backgrounds.
            mae = []
            for rgb in [(15, 15, 20), (240, 240, 240)]:
                bg = Image.new("RGBA", resized_size, rgb + (255,))
                a = Image.alpha_composite(bg, scaled).convert("RGB")
                b = Image.alpha_composite(bg, actual).convert("RGB")
                mae.append(sum(ImageStat.Stat(ImageChops.difference(a, b)).mean) / 3)
            if max(mae) > 8.0:
                raise ValueError(f"Color difference exceeds QA tolerance: {relative}, {mae}")
    if digest(source) != original_hash:
        raise ValueError(f"Original source unexpectedly changed: {relative}")
    return {
        "source": source.relative_to(PUBLIC).as_posix(),
        "thumbnail": target.relative_to(PUBLIC).as_posix(),
        "sourceSize": original_size,
        "thumbnailSize": resized_size,
        "sourceBytes": source.stat().st_size,
        "thumbnailBytes": target.stat().st_size,
        "sourceSha256": original_hash,
        "thumbnailSha256": digest(target),
        "alphaMaxError": alpha_max_error,
        "visibleRgbMaeDarkLight": [round(x, 3) for x in mae],
    }


def main() -> None:
    sources = sorted(p for p in SOURCE.rglob("*.webp") if DEST not in p.parents)
    actual = {p.relative_to(PUBLIC).as_posix() for p in sources}
    mapped = json.loads((PUBLIC / "data" / "eva-sprites.json").read_text(encoding="utf-8"))
    mapped_paths = {path for path in mapped.values() if isinstance(path, str) and path.startswith("assets/mascots/") and path.lower().endswith(".webp")}
    missing = sorted(mapped_paths - actual)
    rows = [make_thumbnail(source) for source in sources]
    output_set = {row["source"] for row in rows}
    if output_set != actual or (mapped_paths & actual) - output_set:
        raise ValueError("An existing mascot variant did not get a verified thumbnail")
    source_bytes = sum(row["sourceBytes"] for row in rows)
    target_bytes = sum(row["thumbnailBytes"] for row in rows)
    report = {"sourceCount": len(rows), "mappedExistingCount": len(mapped_paths & actual), "missingMapperPaths": missing,
              "maxWidth": MAX_WIDTH, "maxHeight": MAX_HEIGHT, "quality": QUALITY, "method": METHOD,
              "sourceBytes": source_bytes, "thumbnailBytes": target_bytes,
              "bytesSavedIfAllVariantsWereTransferred": source_bytes - target_bytes,
              "maxVisibleRgbMae": max(max(row["visibleRgbMaeDarkLight"]) for row in rows),
              "rows": rows}
    REPORT.parent.mkdir(parents=True, exist_ok=True)
    REPORT.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Verified {len(rows)} thumbnails; {source_bytes:,} original bytes -> {target_bytes:,} thumbnail bytes.")
    print(f"Mapper has {len(missing)} already-missing source paths; report lists them (no invented replacements).")


if __name__ == "__main__":
    main()
