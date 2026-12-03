"""Result cache so the same video is never fact-checked (and paid for) twice.

Default is a local SQLite file (zero setup). Set CACHE_BACKEND=firebase and drop a
service-account key at backend/firebase-key.json to use Firestore instead.
"""
import json
import sqlite3
import threading
from datetime import datetime, timezone

import config


class SQLiteCache:
    def __init__(self, path):
        self._path = path
        self._lock = threading.Lock()
        with self._connect() as conn:
            conn.execute(
                "CREATE TABLE IF NOT EXISTS fact_checks ("
                "video_id TEXT PRIMARY KEY, data TEXT NOT NULL, cached_at TEXT NOT NULL)"
            )
            conn.execute(
                "CREATE TABLE IF NOT EXISTS feedback ("
                "id INTEGER PRIMARY KEY AUTOINCREMENT, data TEXT NOT NULL, created_at TEXT NOT NULL)"
            )

    def _connect(self):
        return sqlite3.connect(self._path)

    def get(self, video_id):
        with self._lock, self._connect() as conn:
            row = conn.execute(
                "SELECT data, cached_at FROM fact_checks WHERE video_id = ?", (video_id,)
            ).fetchone()
        if not row:
            return None
        data = json.loads(row[0])
        data["cachedAt"] = row[1]
        return data

    def set(self, video_id, payload):
        with self._lock, self._connect() as conn:
            conn.execute(
                "INSERT OR REPLACE INTO fact_checks (video_id, data, cached_at) VALUES (?, ?, ?)",
                (video_id, json.dumps(payload), datetime.now(timezone.utc).isoformat()),
            )

    def add_feedback(self, record):
        with self._lock, self._connect() as conn:
            conn.execute(
                "INSERT INTO feedback (data, created_at) VALUES (?, ?)",
                (json.dumps(record), datetime.now(timezone.utc).isoformat()),
            )

    def list_feedback(self, limit=200):
        with self._lock, self._connect() as conn:
            rows = conn.execute(
                "SELECT data, created_at FROM feedback ORDER BY id DESC LIMIT ?", (limit,)
            ).fetchall()
        return [{**json.loads(data), "createdAt": created} for data, created in rows]


class FirestoreCache:
    def __init__(self, key_path):
        import firebase_admin
        from firebase_admin import credentials, firestore

        if not firebase_admin._apps:
            firebase_admin.initialize_app(credentials.Certificate(key_path))
        self._firestore = firestore
        self._db = firestore.client()

    def get(self, video_id):
        doc = self._db.collection("fact_checks").document(video_id).get()
        return doc.to_dict() if doc.exists else None

    def set(self, video_id, payload):
        self._db.collection("fact_checks").document(video_id).set(
            {**payload, "cachedAt": self._firestore.SERVER_TIMESTAMP}
        )

    def add_feedback(self, record):
        self._db.collection("feedback").add({**record, "createdAt": self._firestore.SERVER_TIMESTAMP})

    def list_feedback(self, limit=200):
        docs = (self._db.collection("feedback")
                .order_by("createdAt", direction=self._firestore.Query.DESCENDING).limit(limit).stream())
        out = []
        for doc in docs:
            item = doc.to_dict()
            created = item.get("createdAt")
            item["createdAt"] = created.isoformat() if hasattr(created, "isoformat") else None
            out.append(item)
        return out


_cache = None


def get_cache():
    global _cache
    if _cache is None:
        if config.CACHE_BACKEND == "firebase":
            try:
                _cache = FirestoreCache(config.FIREBASE_KEY_PATH)
            except Exception as err:  # missing key / package -> don't take the whole API down
                print(f"[cache] Firebase unavailable ({err}); falling back to SQLite.")
        if _cache is None:
            _cache = SQLiteCache(config.SQLITE_PATH)
    return _cache
