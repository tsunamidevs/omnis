import json
import sqlite3
from contextlib import contextmanager
from pathlib import Path

from .corpus import Corpus, Source, canonical
from .models import Graph, SourceDocument


class SnapshotConflict(ValueError):
    pass


class Store:
    def __init__(self, path: Path):
        self.path = path

    @contextmanager
    def connect(self):
        connection = sqlite3.connect(self.path, timeout=30)
        connection.row_factory = sqlite3.Row
        try:
            connection.execute("PRAGMA foreign_keys = ON")
            with connection:
                yield connection
        finally:
            connection.close()

    def setup(self):
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with self.connect() as connection:
            connection.execute("PRAGMA journal_mode = WAL")
            connection.executescript("""
                CREATE TABLE IF NOT EXISTS snapshots (
                    id TEXT PRIMARY KEY,
                    corpus_hash TEXT NOT NULL,
                    manifest TEXT NOT NULL,
                    graph TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS sources (
                    id TEXT PRIMARY KEY,
                    snapshot_id TEXT NOT NULL REFERENCES snapshots(id),
                    relative_path TEXT NOT NULL,
                    metadata TEXT NOT NULL,
                    text TEXT NOT NULL,
                    UNIQUE(snapshot_id, relative_path)
                );
                CREATE TABLE IF NOT EXISTS analyses (
                    id TEXT PRIMARY KEY,
                    payload TEXT NOT NULL
                );
            """)

    def save_snapshot(self, corpus: Corpus, manifest: dict, graph: Graph):
        snapshot_id = manifest["snapshotId"]
        with self.connect() as connection:
            connection.execute("BEGIN IMMEDIATE")
            existing = connection.execute(
                "SELECT corpus_hash, manifest FROM snapshots WHERE id = ?", (snapshot_id,),
            ).fetchone()
            if existing:
                if existing["corpus_hash"] != corpus.hash:
                    raise SnapshotConflict("Snapshot ID already exists with different content or metadata; use another ID")
                return json.loads(existing["manifest"])
            connection.execute(
                "INSERT INTO snapshots VALUES (?, ?, ?, ?)",
                (snapshot_id, corpus.hash, canonical(manifest), graph.model_dump_json(by_alias=True)),
            )
            connection.executemany(
                "INSERT INTO sources VALUES (?, ?, ?, ?, ?)",
                (
                    (source.document.id, snapshot_id, source.document.relativePath,
                     source.document.model_dump_json(), source.text)
                    for source in corpus.sources
                ),
            )
        return manifest

    def manifests(self):
        with self.connect() as connection:
            rows = connection.execute("SELECT manifest FROM snapshots ORDER BY id DESC")
            return [json.loads(row["manifest"]) for row in rows]

    def snapshot_value(self, snapshot_id: str, field: str):
        columns = {"manifest": "SELECT manifest FROM snapshots WHERE id = ?",
                   "graph": "SELECT graph FROM snapshots WHERE id = ?"}
        with self.connect() as connection:
            row = connection.execute(columns[field], (snapshot_id,)).fetchone()
        return json.loads(row[field]) if row else None

    def source(self, source_id: str):
        with self.connect() as connection:
            row = connection.execute(
                "SELECT metadata, text FROM sources WHERE id = ?", (source_id,),
            ).fetchone()
        return Source(SourceDocument.model_validate_json(row["metadata"]), row["text"]) if row else None

    def sources(self, snapshot_ids: list[str]):
        placeholders = ", ".join("?" for _ in snapshot_ids)
        with self.connect() as connection:
            rows = connection.execute(
                f"SELECT metadata, text FROM sources WHERE snapshot_id IN ({placeholders})",
                snapshot_ids,
            )
            return Corpus.ordered(
                Source(SourceDocument.model_validate_json(row["metadata"]), row["text"])
                for row in rows
            )

    def save_analysis(self, run: dict):
        with self.connect() as connection:
            connection.execute(
                "INSERT INTO analyses (id, payload) VALUES (?, ?)", (run["id"], canonical(run)),
            )

    def analysis(self, run_id: str):
        with self.connect() as connection:
            row = connection.execute("SELECT payload FROM analyses WHERE id = ?", (run_id,)).fetchone()
        return json.loads(row["payload"]) if row else None
