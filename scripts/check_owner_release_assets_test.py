from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from zipfile import ZipFile

from scripts.check_owner_release_assets import CORE, STYLES, verify_mapping, verify_package

CSS = b':host { color: #123; }'
SCRIPT = b'''for(const file of ['owner-pro.css','owner-pro-hotel.css','owner-pro-restaurant.css','owner-pro-operations.css']){const link=realDocument.createElement('link');link.href=new URL(file,assetBase).href;}'''
CURRENT = 'restaurant-os/__bite_release/' + 'a'*40 + '/assets'
PREVIOUS = 'restaurant-os/__bite_release/' + 'b'*40 + '/assets'
ROOT = 'restaurant-os/assets'
PAGE = 'restaurant-os/index.html'


def fixture():
    files = {PAGE: f'<script src="./{CURRENT.removeprefix("restaurant-os/")}/{CORE}?v=1"></script>'.encode()}
    for prefix in (CURRENT, PREVIOUS, ROOT):
        files[f'{prefix}/{CORE}'] = SCRIPT
        for f in STYLES:
            files[f'{prefix}/{f}'] = CSS
    # Retained older releases may contain different historical CSS bytes.
    files[f'{PREVIOUS}/owner-pro.css'] = b':host{color:blue}'
    return files


class OwnerReleaseAssetTests(unittest.TestCase):
    def test_correct_archive_and_directory(self):
        files = fixture()
        self.assertEqual(len(verify_mapping(files)), 12)
        with TemporaryDirectory() as d:
            d = Path(d)
            archive = d/'release.zip'
            with ZipFile(archive, 'w') as z:
                for name, data in files.items():
                    z.writestr(name, data)
            self.assertEqual(len(verify_package(archive)), 12)
            for name, data in files.items():
                p = d/name; p.parent.mkdir(parents=True, exist_ok=True); p.write_bytes(data)
            self.assertEqual(len(verify_package(d)), 12)

    def test_styles_present_in_canonical_path_but_not_next_to_core_are_rejected(self):
        files = fixture()
        for style in STYLES:
            del files[f'{CURRENT}/{style}']
        with self.assertRaisesRegex(ValueError, 'Missing script-relative Owner stylesheet'):
            verify_mapping(files)

    def test_preserved_release_missing_styles_is_rejected(self):
        files = fixture(); del files[f'{PREVIOUS}/owner-pro-hotel.css']
        with self.assertRaisesRegex(ValueError, 'Missing script-relative Owner stylesheet'):
            verify_mapping(files)

    def test_active_style_is_not_stale(self):
        files = fixture(); files[f'{CURRENT}/owner-pro.css'] = b'button{color:red}'
        with self.assertRaisesRegex(ValueError, 'differs from canonical'):
            verify_mapping(files)

    def test_html_fallback_or_empty_css_is_rejected(self):
        for bad in (b'<html><style>button{color:red}</style></html>', b'', b'/* just a comment */'):
            with self.subTest(bad=bad):
                files = fixture(); files[f'{CURRENT}/owner-pro.css'] = bad
                with self.assertRaisesRegex(ValueError, 'Empty or non-CSS'):
                    verify_mapping(files)

    def test_missing_active_core_is_rejected(self):
        files = fixture(); del files[f'{CURRENT}/{CORE}']
        with self.assertRaisesRegex(ValueError, 'Active Owner core missing'):
            verify_mapping(files)

    def test_loader_contract_change_requires_review(self):
        files = fixture(); files[f'{CURRENT}/{CORE}'] = SCRIPT.replace(b"'owner-pro.css'", b"'owner-pro-extra.css'")
        with self.assertRaisesRegex(ValueError, 'loader contract changed'):
            verify_mapping(files)

    def test_external_or_ambiguous_core_reference_is_rejected(self):
        files = fixture(); files[PAGE] = b'<script src="https://example.invalid/assets/owner-pro-core.js"></script>'
        with self.assertRaisesRegex(ValueError, 'non-local'):
            verify_mapping(files)
        files = fixture(); files[PAGE] *= 2
        with self.assertRaisesRegex(ValueError, 'exactly one'):
            verify_mapping(files)

    def test_static_site_layout(self):
        files = {'index.html': b'<script src="assets/owner-pro-core.js?v=1"></script>', f'assets/{CORE}': SCRIPT}
        files.update({f'assets/{name}': CSS for name in STYLES})
        self.assertEqual(len(verify_mapping(files)), 4)

    def test_duplicate_archive_member_is_rejected(self):
        import warnings
        with TemporaryDirectory() as d:
            archive = Path(d)/'dup.zip'
            with warnings.catch_warnings():
                warnings.simplefilter('ignore', UserWarning)
                with ZipFile(archive, 'w') as z:
                    for name, data in fixture().items():
                        z.writestr(name, data)
                    z.writestr(PAGE, b'')
            with self.assertRaisesRegex(ValueError, 'Duplicate archive entries'):
                verify_package(archive)


if __name__ == '__main__':
    unittest.main()
