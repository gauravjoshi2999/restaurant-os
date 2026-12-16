"""Optional output-only profile for the verified Pages project. No network access."""
import json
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


def project_customer_auth(source: str, origin: str) -> str:
    """Keep the provider callback exact even when a direct menu has a query."""
    validate(origin)
    init = "const sb=window.supabase.createClient(SUPABASE_URL,SUPABASE_KEY);"
    dynamic = "window.location.origin+window.location.pathname+(BITE_DIRECT_MODE?window.location.search:'')"
    sites = {
        "const redirectTo=": "google",
        "sb.auth.resetPasswordForEmail(email,{redirectTo:": "recovery",
        "emailRedirectTo:": "signup",
    }
    if source.count(init) != 1 or source.count(dynamic) != len(sites):
        raise ValueError("Review the customer auth callback inventory")
    for prefix, flow in sites.items():
        if source.count(prefix + dynamic) != 1:
            raise ValueError("Review the customer auth callback for " + flow)
        source = source.replace(prefix + dynamic, prefix + "bitePagesCustomerRedirect('" + flow + "')")
    helper = Path(__file__).with_name("h01_customer_auth.js").read_text(encoding="utf-8")
    if helper.count('"__BITE_PAGES_ORIGIN__"') != 1 or "</script" in helper.lower():
        raise ValueError("Review the Pages callback helper")
    helper = helper.replace('"__BITE_PAGES_ORIGIN__"', json.dumps(origin))
    return source.replace(init, helper + init)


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
        if name == "customer.html":
            output = project_customer_auth(output, origin)
        if name == "robots.txt":
            output += "\nDisallow: /restaurant-os/delivery\nDisallow: /restaurant-os/$\n"
        pending[file] = output
    for file, output in pending.items():
        file.write_text(output, encoding="utf-8")
