import hashlib
import json
import re
import stat
from dataclasses import dataclass
from functools import cached_property, lru_cache
from pathlib import Path, PurePosixPath, PureWindowsPath
from zipfile import BadZipFile, ZipFile

import tiktoken

from .models import SourceDocument

TOKENIZER = "o200k_base"
TYPES = {
    ".cfg": "switch", ".uci": "openwrt", ".pve": "proxmox",
    ".pbs": "pbs", ".yaml": "yaml", ".yml": "yaml", ".service": "systemd",
    ".timer": "systemd", ".log": "log", ".zone": "dns",
    ".md": "markdown", ".txt": "text", ".csv": "csv", ".json": "json",
    ".conf": "configuration",
}
MAX_FILE_BYTES = 16 * 1024**2
MAX_IMPORT_BYTES = 96 * 1024**2
MAX_FILES = 20_000
SNAPSHOT_PATTERN = re.compile(r"[a-zA-Z0-9][a-zA-Z0-9_.-]{0,79}\Z")
PRIVATE_KEY = re.compile(
    r"-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?"
    r"(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$)"
)
SECRET = re.compile(
    r'''(?im)(\b(?:password|passwd|secret|api[_-]?key|access[_-]?token|token)'''
    r'''["']?[ \t]*[:=][ \t]*|^authorization:[ \t]*(?:bearer|basic)[ \t]+)'''
    r'''("(?:\\.|[^"\r\n\\])*"|'[^'\r\n]*'|[^,\r\n}\]#&]+)'''
)
URI_PASSWORD = re.compile(r"(?<=://)([^/\s:@]+):([^/\s@]+)@")


class ImportProblem(ValueError):
    pass


@lru_cache(maxsize=1)
def encoding():
    return tiktoken.get_encoding(TOKENIZER)


def estimate(text: str) -> int:
    return len(encoding().encode_ordinary(text))


def sha256(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def canonical(value: object) -> str:
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"))


def source_id(snapshot_id: str, relative_path: str) -> str:
    return "src-" + sha256(f"{snapshot_id}\0{relative_path}")[:24]


def text_lines(text: str) -> list[str]:
    if not text:
        return []
    return (text[:-1] if text.endswith("\n") else text).split("\n")


def validate_snapshot_id(snapshot_id: str) -> None:
    if not SNAPSHOT_PATTERN.fullmatch(snapshot_id):
        raise ImportProblem("Snapshot ID must start with a letter or digit and contain only letters, digits, dots, underscores or hyphens")


def normalize(data: bytes, path: str) -> str:
    try:
        text = data.decode("utf-8-sig")
    except UnicodeDecodeError as exc:
        raise ImportProblem(f"{path}: expected UTF-8 text") from exc
    if any(value < 32 and value not in (9, 10, 13) for value in data):
        raise ImportProblem(f"{path}: contains binary control characters")
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    def redact_key(match):
        return "\n".join("[redacted key]" if line else "" for line in match[0].split("\n"))

    def redact_assignment(match):
        prefix, value = match.groups()
        if value.startswith(('"', "'")):
            return prefix + value[0] + "[redacted]" + value[0]
        if '"' in prefix:
            return prefix + '"[redacted]"'
        return prefix + "[redacted]"

    text = PRIVATE_KEY.sub(redact_key, text)
    text = SECRET.sub(redact_assignment, text)
    return URI_PASSWORD.sub(r"\1:[redacted]@", text)


@dataclass(frozen=True)
class Source:
    document: SourceDocument
    text: str

    @cached_property
    def lines(self) -> list[str]:
        return text_lines(self.text)

    def render(self, start: int = 1, end: int | None = None) -> str:
        end = len(self.lines) if end is None else end
        document = self.document
        metadata = canonical({
            "sourceId": document.id, "path": document.relativePath,
            "snapshotId": document.snapshotId, "kind": document.kind,
            "observedAt": document.observedAt, "lines": [start, end],
            "sha256": document.sha256,
        })
        numbered = "\n".join(
            f"{line_number:04d} | {line}"
            for line_number, line in enumerate(self.lines[start - 1:end], start)
        )
        return f"\nBEGIN SOURCE {metadata}\n{numbered}\nEND SOURCE {document.id}\n"


def make_source(snapshot_id: str, path: str, data: bytes, observed_at: str | None) -> Source:
    suffix = PurePosixPath(path).suffix.lower()
    if suffix not in TYPES:
        raise ImportProblem(f"{path}: unsupported file type; import a supported text export")
    text = normalize(data, path)
    document = SourceDocument(
        id=source_id(snapshot_id, path), snapshotId=snapshot_id,
        relativePath=path, kind=TYPES[suffix], sha256=sha256(text),
        byteCount=len(text.encode("utf-8")), lineCount=len(text_lines(text)),
        estimatedTokens=estimate(text), observedAt=observed_at,
    )
    return Source(document, text)


@dataclass(frozen=True)
class Corpus:
    sources: tuple[Source, ...]

    @classmethod
    def ordered(cls, sources):
        return cls(tuple(sorted(sources, key=lambda source: (
            source.document.snapshotId, source.document.relativePath,
        ))))

    @cached_property
    def hash(self) -> str:
        return sha256(canonical([
            source.document.model_dump(mode="json") for source in self.sources
        ]))

    @cached_property
    def lookup(self):
        return {source.document.id: source for source in self.sources}

    @cached_property
    def rendered(self) -> str:
        return self.header + "".join(source.render() for source in self.sources)

    @property
    def header(self) -> str:
        return (
            f"CORPUS {self.hash} | {len(self.sources)} selected source documents\n"
            "Each source header identifies its original document and displayed line range.\n"
        )

    def manifest(self, snapshot_id: str, observed_at: str | None):
        return {
            "schemaVersion": "1.0", "snapshotId": snapshot_id,
            "observedAt": observed_at, "corpusHash": self.hash,
            "estimatedTokens": estimate(self.rendered), "tokenizer": TOKENIZER,
            "sources": [source.document.model_dump() for source in self.sources],
        }


def check_relative(path: str) -> None:
    if (
        "\\" in path or PureWindowsPath(path).drive or PurePosixPath(path).is_absolute()
        or any(part.casefold() in ("", ".", "..", ".brief", "evaluator", "answer-key.json")
               for part in path.split("/"))
        or any(character in path for character in ':*?"<>|\0')
        or any(PureWindowsPath(part).is_reserved() or part.endswith((" ", "."))
               for part in path.split("/"))
    ):
        raise ImportProblem(f"Unsafe or reserved source path: {path}")


def check_links(path: Path) -> None:
    if path.is_symlink() or path.is_junction():
        raise ImportProblem("Symlinks and junctions cannot be imported")


def directory_members(root: Path):
    pending = [root]
    while pending:
        for path in sorted(pending.pop().iterdir(), reverse=True):
            check_links(path)
            relative = path.relative_to(root).as_posix()
            check_relative(relative)
            if path.is_dir():
                pending.append(path)
                continue
            if not path.is_file():
                raise ImportProblem(f"{relative}: unsupported filesystem entry")
            size = path.stat().st_size

            def read_file(member=path):
                with member.open("rb") as handle:
                    return handle.read(MAX_FILE_BYTES + 1)

            yield relative, size, read_file


def archive_members(path: Path):
    if path.stat().st_size > MAX_IMPORT_BYTES:
        raise ImportProblem("ZIP archive exceeds the size limit")
    try:
        with ZipFile(path) as archive:
            if len(archive.infolist()) > MAX_FILES * 2:
                raise ImportProblem("ZIP contains too many entries")
            for item in archive.infolist():
                raw_name = item.orig_filename
                relative = raw_name.removesuffix("/") if item.is_dir() else raw_name
                check_relative(relative)
                file_type = stat.S_IFMT(item.external_attr >> 16)
                if file_type not in (0, stat.S_IFREG, stat.S_IFDIR):
                    raise ImportProblem(f"{relative}: unsupported ZIP entry type")
                if item.is_dir():
                    continue
                if item.flag_bits & 1:
                    raise ImportProblem(f"{relative}: encrypted ZIP entries are unsupported")

                def read_member(member=item):
                    with archive.open(member) as handle:
                        return handle.read(MAX_FILE_BYTES + 1)

                yield relative, item.file_size, read_member
    except (BadZipFile, RuntimeError, NotImplementedError) as exc:
        raise ImportProblem("Malformed or unsupported ZIP archive") from exc


def ingest(path: Path, snapshot_id: str, observed_at: str | None = None) -> Corpus:
    validate_snapshot_id(snapshot_id)
    path = path.absolute()
    for component in (*reversed(path.parents), path):
        check_links(component)
    if path.is_dir():
        members = directory_members(path)
    elif path.is_file() and path.suffix.lower() == ".zip":
        members = archive_members(path)
    else:
        raise ImportProblem("Choose an existing local directory or ZIP archive")
    sources = []
    names = set()
    total = 0
    for name, size, read in members:
        if name.casefold() in names:
            raise ImportProblem(f"Duplicate source path: {name}")
        names.add(name.casefold())
        if len(names) > MAX_FILES or size > MAX_FILE_BYTES or total + size > MAX_IMPORT_BYTES:
            raise ImportProblem("Import exceeds file count or size limits; select a smaller snapshot")
        data = read()
        if len(data) != size:
            raise ImportProblem(f"{name}: file size changed during import or disagrees with ZIP metadata")
        total += len(data)
        sources.append(make_source(snapshot_id, name, data, observed_at))
    if not sources:
        raise ImportProblem("Snapshot contains no supported source files")
    return Corpus.ordered(sources)
