"""The published site links only to files that ship with it, so nothing 404s on GitHub Pages."""

from __future__ import annotations

import re
from html.parser import HTMLParser
from pathlib import Path

from hscm import config

SITE = config.REPO_ROOT / "site"
EXTERNAL = re.compile(r"^(https?:|mailto:|data:|#)")


class _Refs(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.refs: list[str] = []
        self.meta: dict[str, str] = {}

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        for key in ("href", "src"):
            if attrs.get(key):
                self.refs.append(attrs[key])
        if tag == "meta" and attrs.get("property") and attrs.get("content"):
            self.meta[attrs["property"]] = attrs["content"]


def _parse(page: Path) -> _Refs:
    parser = _Refs()
    parser.feed(page.read_text(encoding="utf-8"))
    return parser


def test_every_local_link_points_at_a_file_in_the_site():
    pages = sorted(SITE.glob("*.html"))
    assert pages, "site/ has no pages"
    for page in pages:
        for ref in _parse(page).refs:
            if EXTERNAL.match(ref):
                continue
            path = ref.split("#")[0].split("?")[0]
            target = SITE / path if path not in ("", "./") else SITE / "index.html"
            if target.is_dir():
                target = target / "index.html"
            assert target.is_file(), f"{page.name} links to {ref}, which is not in site/"


def test_fonts_named_in_the_stylesheet_ship_with_the_site():
    css = (SITE / "learn.css").read_text(encoding="utf-8")
    for url in re.findall(r"url\(([^)]+)\)", css):
        assert (SITE / url.strip("'\"")).is_file(), url


def test_the_share_preview_image_is_published_with_the_site():
    meta = _parse(SITE / "index.html").meta
    image = meta["og:image"]
    assert image.startswith(meta["og:url"]), "og:image should live under the site's own address"
    assert (SITE / image[len(meta["og:url"]):]).is_file()
