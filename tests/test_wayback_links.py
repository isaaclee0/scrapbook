import unittest
from unittest.mock import patch

from bs4 import BeautifulSoup

import app
from tests.test_pin_overlay_routes import FakeConnection, PIN, USER


SOURCE = "http://source.example.test/page?a=1&b=2#part"
HTTP_SNAPSHOT = "http://web.archive.org/web/20210506070809/" + SOURCE
HTTPS_SNAPSHOT = "https://web.archive.org/web/20210506070809/" + SOURCE


class WaybackLinkTests(unittest.TestCase):
    def setUp(self):
        self.client = app.app.test_client()
        user = patch.object(app, "get_current_user", return_value=USER)
        user.start()
        self.addCleanup(user.stop)

    def test_saved_snapshot_upgrades_only_the_outer_url(self):
        pin = dict(PIN, link=SOURCE, link_status="archived", archive_url=HTTP_SNAPSHOT)
        with patch.object(app, "get_db_connection", return_value=FakeConnection([pin, [], []])):
            page = self.client.get("/pin/42")
        html = BeautifulSoup(page.data, "html.parser")
        self.assertEqual(html.select_one(".archive-link")["href"], HTTPS_SNAPSHOT)
        self.assertEqual(html.select_one("#urlDisplay")["href"], SOURCE)

    def test_saved_wayback_source_and_browse_link_use_https(self):
        pin = dict(PIN, link=HTTP_SNAPSHOT, link_status="broken")
        with patch.object(app, "get_db_connection", return_value=FakeConnection([pin, [], []])):
            page = self.client.get("/pin/42?embedded=1&board_id=9")
        html = BeautifulSoup(page.data, "html.parser")
        self.assertEqual(html.select_one("#urlDisplay")["href"], HTTPS_SNAPSHOT)
        self.assertEqual(html.select_one(".archive-link")["href"],
                         "https://web.archive.org/web/*/" + HTTPS_SNAPSHOT)

    def test_recent_checks_upgrade_old_links_and_preserve_missing_archives(self):
        rows = [
            dict(link=SOURCE, archive_url=HTTP_SNAPSHOT, last_checked=None),
            dict(link=HTTP_SNAPSHOT, archive_url=None, last_checked=None),
            dict(link=SOURCE, archive_url=HTTPS_SNAPSHOT, last_checked=None),
        ]
        with patch.object(app, "get_db_connection", return_value=FakeConnection([rows])):
            checks = self.client.get("/api/link-health/recent").json["recent_checks"]
        self.assertEqual([(c["link"], c["archive_url"]) for c in checks],
                         [(SOURCE, HTTPS_SNAPSHOT), (HTTPS_SNAPSHOT, None), (SOURCE, HTTPS_SNAPSHOT)])

    def test_pin_apis_return_https_for_legacy_wayback_sources(self):
        pin = dict(PIN, link=HTTP_SNAPSHOT, board_sort_date=None)
        for path, rows in (
            ("/api/pin/42/card", [pin.copy()]),
            ("/api/board/9/pins", [{"id": 9}, [pin.copy()]]),
            ("/api/search/pins?q=pin", [[pin.copy()]]),
            ("/api/random-pins", [{"count": 1}, [pin.copy()]]),
        ):
            with self.subTest(path=path), patch.object(app, "get_db_connection", return_value=FakeConnection(rows)):
                data = self.client.get(path).json
                result = data["pin"] if "pin" in data else data["pins"][0]
                self.assertEqual(result["link"], HTTPS_SNAPSHOT)

    def test_health_and_manual_lookups_save_and_return_https(self):
        closest = dict(available=True, url=HTTP_SNAPSHOT, timestamp="20210506070809")
        for path in ("/api/check-pin-url/42", "/check-archive/42"):
            connection = FakeConnection([dict(PIN, link=SOURCE), None])
            with self.subTest(path=path), \
                    patch.object(app, "get_db_connection", return_value=connection), \
                    patch.object(app, "_probe_url", return_value=404), \
                    patch.object(app.event_bus, "publish"), \
                    patch.object(app.requests, "get") as get:
                get.return_value.status_code = 200
                get.return_value.json.return_value = {"archived_snapshots": {"closest": closest}}
                response = self.client.post(path)
                self.assertEqual(response.status_code, 200)
                self.assertEqual(response.json["archive_url"], HTTPS_SNAPSHOT)
                self.assertEqual(connection.cursor_instance.last_params,
                                 (42, SOURCE, "archived", HTTPS_SNAPSHOT))

    def test_new_sources_upgrade_only_the_exact_wayback_host(self):
        self.assertEqual(app.sanitize_url(HTTP_SNAPSHOT), HTTPS_SNAPSHOT)
        self.assertEqual(app.sanitize_url("HTTP://WEB.ARCHIVE.ORG:80/web/foo"),
                         "https://web.archive.org/web/foo")
        for url in (SOURCE, HTTPS_SNAPSHOT, "http://web.archive.org.example.test/page",
                    "http://example.test/?next=" + HTTP_SNAPSHOT):
            self.assertEqual(app.sanitize_url(url), url)
