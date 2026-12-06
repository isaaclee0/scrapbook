"""Render the before/after pages for browser tests using the route integration database."""
import json
import sys
from contextlib import redirect_stdout
from pathlib import Path
from unittest.mock import patch

import mysql.connector
import redis

sys.path.insert(0, str(Path(__file__).resolve().parents[3]))

with redirect_stdout(sys.stderr):
    # The app initializes its connection pool and indexes on import.
    with patch('mysql.connector.pooling.MySQLConnectionPool', side_effect=mysql.connector.Error('test DB')), \
         patch('mysql.connector.connect', side_effect=mysql.connector.Error('test DB')), \
         patch('redis.Redis.ping', side_effect=redis.ConnectionError('test cache')):
        from tests.test_gallery_integration import GalleryIntegrationTests

    fixture = GalleryIntegrationTests()
    fixture.setUp()
    try:
        fixture.db.execute("UPDATE pins SET image_url='/static/images/logo.png' WHERE id=42")
        fixture.db.execute("INSERT INTO boards(id,user_id,name) VALUES (10,7,'Baking')")
        fixture.db.execute("INSERT INTO sections(id,user_id,board_id,name) VALUES (4,7,10,'Bread')")
        fixture.db.execute("""INSERT INTO pins(id,user_id,board_id,title,image_url,created_at)
                              VALUES (44,7,10,'Existing recipe','/static/images/logo.png','2020-01-01')""")

        fixture.db.execute("UPDATE boards SET default_image_url='/static/images/logo.png'")

        def page(path):
            response = fixture.client.get(path)
            assert response.status_code == 200, path
            return response.get_data(as_text=True)

        views = {key: page(path) for key, path in {
            'home': '/', 'source': '/board/9', 'standalone': '/pin/42',
            'embedded': '/pin/42?embedded=1&board_id=9',
        }.items()}
        saved = fixture.client.post('/move-pin/42', headers=fixture.headers, json={'board_id': 10, 'section_id': 4})
        assert saved.status_code == 200, saved.json
        views.update(sourceAfter=page('/board/9'), destination=page('/board/10?highlight=42'))
    finally:
        fixture.doCleanups()

print(json.dumps(views))
