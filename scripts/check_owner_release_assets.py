#!/usr/bin/env python3
"""Fail a release if Owner's dynamically loaded CSS is absent from its actual package.

Run against the final, untouched ZIP (Cloudflare) or static output directory.
This is a local, read-only check; no network, live database, or credentials.
"""
from __future__ import annotations

import argparse
import posixpath
import re
import sys
from collections.abc import Callable, Collection, Mapping
from html.parser import HTMLParser
from pathlib import Path, PurePosixPath
from urllib.parse import urlsplit, unquote
from zipfile import ZipFile

CORE = 'owner-pro-core.js'
STYLES = frozenset(('owner-pro.css', 'owner-pro-hotel.css', 'owner-pro-restaurant.css', 'owner-pro-operations.css'))
MAX_ASSET_BYTES = 4_000_000


class _CoreLinks(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.sources = []

    def handle_starttag(self, tag, attrs):
        src = dict(attrs).get('src') if tag == 'script' else None
        if src and PurePosixPath(urlsplit(src).path).name == CORE:
            self.sources.append(src)


def _resolve(page: str, src: str) -> str:
    parts = urlsplit(src)
    if parts.scheme or parts.netloc or '\\' in src or unquote(parts.path) != parts.path:
        raise ValueError(f'Unsafe or non-local Owner core source: {src}')
    path = posixpath.normpath(parts.path.lstrip('/') if parts.path.startswith('/') else posixpath.join(posixpath.dirname(page), parts.path))
    if path == '..' or path.startswith('../'):
        raise ValueError(f'Owner core source escapes package: {src}')
    return path


def verify_owner_assets(names: Collection[str], read: Callable[[str], bytes]) -> tuple[str, ...]:
    """Check the actual core URL and its four script-relative CSS assets, including retained releases."""
    keys = set(names)
    if len(keys) != len(names):
        raise ValueError('Duplicate archive entries')
    page = 'restaurant-os/index.html' if 'restaurant-os/index.html' in keys else 'index.html'
    if page not in keys:
        raise ValueError('Owner workspace index.html missing')
    root = posixpath.join(posixpath.dirname(page), 'assets')
    parser = _CoreLinks()
    parser.feed(read(page).decode('utf-8'))
    if len(parser.sources) != 1:
        raise ValueError('Owner workspace must reference exactly one core module')
    active = _resolve(page, parser.sources[0])
    if active not in keys:
        raise ValueError(f'Active Owner core missing: {active}')
    cores = sorted(p for p in keys if PurePosixPath(p).name == CORE and (p == f'{root}/{CORE}' or p.startswith(posixpath.join(posixpath.dirname(page), '__bite_release') + '/')))
    if active not in cores:
        raise ValueError(f'Active Owner core uses unsupported package path: {active}')
    validated = []
    for core in cores:
        body = read(core)
        # Enforce the actual script-relative loader contract; if a new dependency is
        # added to the loader, the validator must be updated rather than silently passing.
        contract = re.search(rb'for\s*\(const\s+file\s+of\s+\[([^\]]+)\]\)\s*\{\s*const\s+link\s*=\s*realDocument\.createElement\([\'\"]link[\'\"]\)', body)
        declared = set(re.findall(rb'[\'\"]([^\'\"]+\.css)[\'\"]', contract.group(1))) if contract else set()
        if declared != {n.encode() for n in STYLES} or b'new URL(file,assetBase)' not in body:
            raise ValueError(f'Owner stylesheet loader contract changed: {core}')
        for css in sorted(STYLES):
            asset = posixpath.join(posixpath.dirname(core), css)
            if asset not in keys:
                raise ValueError(f'Missing script-relative Owner stylesheet: {asset}')
            data = read(asset)
            # A missing-file HTML fallback is not a usable stylesheet.
            meaningful = re.sub(rb'/\*.*?\*/', b'', data, flags=re.S).strip()
            if not meaningful or meaningful.startswith(b'<') or b'{' not in meaningful or b'}' not in meaningful:
                raise ValueError(f'Empty or non-CSS Owner stylesheet: {asset}')
            if core == active:
                canonical = f'{root}/{css}'
                if canonical not in keys or data != read(canonical):
                    raise ValueError(f'Active Owner stylesheet differs from canonical packaged asset: {asset}')
            validated.append(asset)
    return tuple(validated)


def verify_mapping(files: Mapping[str, bytes]) -> tuple[str, ...]:
    return verify_owner_assets(files.keys(), files.__getitem__)


def verify_package(path: Path) -> tuple[str, ...]:
    if path.is_dir():
        entries = {p.relative_to(path).as_posix(): p for p in path.rglob('*') if p.is_file()}
        def read(name):
            item = entries[name]
            if item.stat().st_size > MAX_ASSET_BYTES:
                raise ValueError(f'Oversized asset: {name}')
            return item.read_bytes()
        return verify_owner_assets(entries.keys(), read)
    with ZipFile(path) as package:
        names = [info.filename for info in package.infolist() if not info.is_dir()]
        def read(name):
            if package.getinfo(name).file_size > MAX_ASSET_BYTES:
                raise ValueError(f'Oversized asset: {name}')
            return package.read(name)
        return verify_owner_assets(names, read)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('package', type=Path, help='actual final ZIP or static output directory')
    args = parser.parse_args()
    try:
        validated = verify_package(args.package)
    except (ValueError, OSError, UnicodeError, KeyError) as exc:
        print(f'FAIL: {exc}', file=sys.stderr)
        return 1
    print(f'PASS: {len(validated)} script-relative Owner CSS files in final package')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
