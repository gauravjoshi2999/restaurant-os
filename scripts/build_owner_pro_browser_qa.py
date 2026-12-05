"""Copy isolated fixtures and runtime code to a managed static browser QA checkout."""
from pathlib import Path
import argparse
import json
import re
import shutil

parser = argparse.ArgumentParser()
parser.add_argument('destination', type=Path)
args = parser.parse_args()
root = Path(__file__).resolve().parents[1]
destination = args.destination.resolve()
assert destination != root and root not in destination.parents, 'Keep QA serving outside the production checkout.'
destination.mkdir(parents=True, exist_ok=True)
(destination / '.openai').mkdir(exist_ok=True)
(destination / '.openai/hosting.json').write_text(json.dumps({'static': {'directory': 'public'}}))
public = destination / 'public'
public.mkdir(exist_ok=True)
owner = (root / 'index.html').read_text(encoding='utf-8')
boot_guard = re.search(r'<style id="bite-auth-boot-guard">.*?</style>', owner, re.S)
assert boot_guard, 'Use the actual Owner boot visibility guard in the wrapper fixture.'
fixture = (root / 'qa/browser/index.html').read_text(encoding='utf-8')
assert fixture.count('<!-- QA_OWNER_BOOT_GUARD -->') == 1
(public / 'index.html').write_text(fixture.replace('<!-- QA_OWNER_BOOT_GUARD -->', boot_guard.group()), encoding='utf-8')
shutil.copy2(root / 'qa/browser/fixture.js', public / 'fixture.js')
shutil.copytree(root / 'assets', public / 'assets', dirs_exist_ok=True)
(public / 'fixtures').mkdir(exist_ok=True)
for name in ['hotel', 'restaurant', 'operations']:
    source = root / 'scripts/fixtures' / f'owner_pro_{name}_data.json'
    shutil.copy2(source, public / 'fixtures' / source.name)
shutil.copy2(root / 'qa/reference/bite-owner-interactive-preview.html', public / 'reference.html')
print('Isolated QA static files prepared at', destination)
