"""Optional output-only profile for the verified Pages project. No network access."""
import re
from pathlib import Path

LEGACY = "https://gauravjoshi2999.github.io"
COUNTS = {
    "index.html": 2, "customer.html": 3, "assets/bite-direct-order.js": 1,
    "assets/owner-hotel-accounts.js": 1, "sitemap.xml": 1, "robots.txt": 1,
}


def validate(origin):
    if origin == "https://bite-h01-qa.pages.dev" or not re.fullmatch(
        r"https://[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.pages\.dev", origin
    ):
        raise ValueError("Expected a verified production Pages origin without path or port")
    return origin


def apply_pages_links(site: Path, origin: str, sha: str):
    validate(origin)
    if not re.fullmatch(r"[0-9a-f]{40}", sha):
        raise ValueError("Pages build requires BITE_DEPLOY_SHA")
    pending = {}
    for name, count in COUNTS.items():
        file = site / name
        source = file.read_text(encoding="utf-8")
        if source.count(LEGACY + "/restaurant-os/") != count:
            raise ValueError("Review the public link inventory for " + name)
        output = source.replace(LEGACY + "/restaurant-os/", origin + "/restaurant-os/")
        for entry in ("customer", "delivery"):
            path = origin + "/restaurant-os/" + entry
            output = output.replace(path + ".html", path)
        if name == "robots.txt":
            output += "\nDisallow: /restaurant-os/delivery\nDisallow: /restaurant-os/$\n"
        pending[file] = output
    for file, output in pending.items():
        file.write_text(output, encoding="utf-8")
