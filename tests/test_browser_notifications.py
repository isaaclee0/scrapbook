"""Prevent browser-owned prompts from returning to shipped UI code."""
import json
import re
import unittest
from pathlib import Path


class BrowserNotificationTests(unittest.TestCase):
    def test_first_party_ui_uses_app_dialogs(self):
        root = Path(__file__).resolve().parents[1]
        browser_prompt = re.compile(
            r'\b(?:alert|confirm|prompt)\s*\(|\bNotification\s*(?:\(|\.requestPermission)|'
            r'\b(?:chrome|browser)\.notifications\b|\.showNotification\s*\(|\.reportValidity\s*\('
        )
        for directory in ('templates', 'static/js', 'chrome-extension'):
            for source in (root / directory).rglob('*'):
                if source.suffix in {'.html', '.js'}:
                    with self.subTest(source=source.relative_to(root)):
                        self.assertNotRegex(source.read_text(), browser_prompt)
        manifest = json.loads((root / 'chrome-extension/manifest.json').read_text())
        for key in ('permissions', 'optional_permissions'):
            self.assertNotIn('notifications', manifest.get(key, []))
