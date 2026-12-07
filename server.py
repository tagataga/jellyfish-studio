"""FP-30X Piano Studio 本地服务端（纯 Python 标准库，无第三方依赖）。"""

from __future__ import annotations

import argparse
import hashlib
import json
import mimetypes
import os
import re
import shutil
import socket
import subprocess
import sys
import uuid
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, quote, unquote, urlparse
from urllib.request import Request as UrlRequest, urlopen

import db
import repertoire_roulette as roulette

BASE_DIR = Path(__file__).resolve().parent
WEB_DIR = BASE_DIR / "web"
SAMPLES_DIR = WEB_DIR / "assets" / "samples"

# 本机只读挂载的乐谱目录（通过环境变量 JELLYFISH_SCORE_DIRS 或页面设置 extra_score_dirs 配置）
MOUNTED_SCORE_INDEX: dict[str, Path] = {}

CATEGORY_FOLDER_MAP = {
    "czerny849": "车尔尼 849",
    "classical_mini": "古典小曲",
    "annotated": "已标注",
    "forscore": "forScore 导入",
}

MAX_PDF_BYTES = 60 * 1024 * 1024  # 60 MB


def sanitize_filename(name: str, fallback: str = "score") -> str:
    cleaned = re.sub(r'[<>:"/\\|?*\x00-\x1f]+', "_", name.strip())
    cleaned = re.sub(r"\s+", " ", cleaned).strip(" .")
    return cleaned[:100] or fallback


def clean_score_metadata(raw_filename: str) -> tuple[str, str]:
    """清洗 IMSLP / forScore 常见 PDF 文件名，拆出整洁标题与作曲家。"""
    stem = Path(raw_filename or "score.pdf").stem.strip()
    # 剥离 IMSLP123456-PMLP789012- 等编号前缀
    stem = re.sub(r"^IMSLP\d+[-_]?(?:PMLP\d+[-_]?)?", "", stem, flags=re.I)
    stem = re.sub(r"[=_]+", " ", stem)
    stem = re.sub(r"\s+", " ", stem).strip(" -_")
    if not stem:
        return ("未命名乐谱", "")

    composer = ""
    title = stem
    # 若形如 "FAURÉ - Sicilienne Op.78" 或 "Chopin - Ballade No.1"，尝试提取作曲家
    m = re.match(r"^([A-Za-zÀ-ÿ.\s]{2,26})\s*[-–—]\s*(.+)$", stem)
    if m:
        cand_comp = m.group(1).strip()
        cand_title = m.group(2).strip()
        if len(cand_comp.split()) <= 3 and len(cand_title) >= 2:
            composer = cand_comp.title() if cand_comp.isupper() else cand_comp
            title = cand_title
    return (title[:120], composer[:60])


def get_mounted_score_dirs(settings: dict[str, Any] | None = None) -> list[Path]:
    dirs: list[Path] = []
    seen: set[str] = set()
    candidates: list[Path] = []
    env_dirs = os.environ.get("JELLYFISH_SCORE_DIRS", "").strip()
    if env_dirs:
        for seg in re.split(r"[;\n]+", env_dirs):
            seg = seg.strip()
            if seg:
                candidates.append(Path(seg))
    # 若存在常见 iCloud Drive forScore 同步目录也自动探测挂载
    home = Path.home()
    for icloud_sub in ("iCloudDrive\\forScore", "iCloudDrive\\iCloud~com~forscore~forscore"):
        p = home / icloud_sub
        if p.exists() and p.is_dir():
            candidates.append(p)
    extra = str((settings or {}).get("extra_score_dirs", "") or "").strip()
    if extra:
        for seg in re.split(r"[;\n]+", extra):
            seg = seg.strip()
            if seg:
                candidates.append(Path(seg))
    for d in candidates:
        try:
            rd = d.resolve()
        except OSError:
            continue
        key = str(rd).lower()
        if key not in seen and rd.exists() and rd.is_dir():
            seen.add(key)
            dirs.append(rd)
    return dirs


def scan_mounted_scores(settings: dict[str, Any] | None = None) -> list[dict[str, Any]]:
    """只读扫描用户配置的本机挂载乐谱目录并建立安全 token 映射。"""
    MOUNTED_SCORE_INDEX.clear()
    items: list[dict[str, Any]] = []
    for root in get_mounted_score_dirs(settings):
        try:
            pdf_paths = sorted(root.rglob("*.pdf"))
        except OSError:
            continue
        for p in pdf_paths[:160]:
            try:
                rp = p.resolve()
                rp.relative_to(root)
                st = rp.stat()
            except (OSError, ValueError):
                continue
            token = hashlib.sha1(str(rp).lower().encode("utf-8")).hexdigest()[:12]
            MOUNTED_SCORE_INDEX[token] = rp
            title, composer = clean_score_metadata(rp.name)
            rel_folder = str(rp.parent.relative_to(root)) if rp.parent != root else root.name
            items.append(
                {
                    "token": token,
                    "id": f"mount:{token}",
                    "title": title,
                    "composer": composer,
                    "original_name": rp.name,
                    "folder": rel_folder,
                    "file_size": st.st_size,
                    "url": f"/api/mounted-scores/{token}/file",
                }
            )
    return items


# 常见中/日文作曲家名快速映射到 IMSLP 英文检索词
IMSLP_QUERY_ALIASES = {
    "拉威尔": "Ravel",
    "ラヴェル": "Ravel",
    "德彪西": "Debussy",
    "ドビュッシー": "Debussy",
    "肖邦": "Chopin",
    "ショパン": "Chopin",
    "李斯特": "Liszt",
    "リスト": "Liszt",
    "巴赫": "Bach",
    "バッハ": "Bach",
    "贝多芬": "Beethoven",
    "ベートーヴェン": "Beethoven",
    "莫扎特": "Mozart",
    "モーツァルト": "Mozart",
    "舒曼": "Schumann",
    "シューマン": "Schumann",
    "舒伯特": "Schubert",
    "シューベルト": "Schubert",
    "勃拉姆斯": "Brahms",
    "ブラームス": "Brahms",
    "拉赫玛尼诺夫": "Rachmaninoff",
    "ラフマニノフ": "Rachmaninoff",
    "斯克里亚宾": "Scriabin",
    "普罗科菲耶夫": "Prokofiev",
    "福雷": "Faure",
    "フォーレ": "Faure",
    "萨蒂": "Satie",
    "サティ": "Satie",
    "门德尔松": "Mendelssohn",
    "车尔尼": "Czerny",
    "久石让": "Hisaishi",
    "月光": "Moonlight",
    "水之嬉戏": "Jeux d'eau",
    "镜子": "Miroirs",
    "夜之幽灵": "Gaspard de la nuit",
    "帕凡舞曲": "Pavane",
    "叙事曲": "Ballade",
    "夜曲": "Nocturne",
    "前奏曲": "Prelude",
    "练习曲": "Etude",
    "奏鸣曲": "Sonata",
}


def search_imslp_catalog(query: str) -> dict[str, Any]:
    raw_q = (query or "").strip()
    if not raw_q:
        return {"ok": True, "query": "", "mapped_query": "", "items": []}

    mapped = raw_q
    for k, v in IMSLP_QUERY_ALIASES.items():
        if k in mapped:
            mapped = mapped.replace(k, f" {v} ")
    mapped = re.sub(r"\s+", " ", mapped).strip()

    api_url = (
        "https://imslp.org/api.php?action=query&list=search&format=json&srlimit=14&srnamespace=0&srsearch="
        + quote(mapped)
    )
    items: list[dict[str, str]] = []
    try:
        req = UrlRequest(api_url, headers={"User-Agent": "Jellyfish-Studio/1.0"})
        with urlopen(req, timeout=8) as resp:
            payload = json.loads(resp.read().decode("utf-8", errors="ignore"))
        hits = ((payload.get("query") or {}).get("search") or []) if isinstance(payload, dict) else []
        for h in hits:
            t = str(h.get("title", "")).strip()
            if t and not t.startswith("Category:"):
                wiki_slug = quote(t.replace(" ", "_"), safe="/:(),'!-")
                items.append({"title": t, "url": f"https://imslp.org/wiki/{wiki_slug}"})
    except Exception:
        pass

    search_fallback_url = f"https://imslp.org/index.php?title=Special:Search&search={quote(mapped)}"
    return {
        "ok": True,
        "query": raw_q,
        "mapped_query": mapped,
        "search_url": search_fallback_url,
        "items": items,
    }


def detect_lan_ip() -> str:
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect(("8.8.8.8", 80))
            ip = s.getsockname()[0]
            if ip and not ip.startswith("127."):
                return ip
    except OSError:
        pass
    try:
        host_ip = socket.gethostbyname(socket.gethostname())
        if host_ip and not host_ip.startswith("127."):
            return host_ip
    except OSError:
        pass
    return "127.0.0.1"


def detect_tailscale_ip() -> str:
    ts_exe = Path(r"C:\Program Files\Tailscale\tailscale.exe")
    if ts_exe.exists():
        try:
            out = subprocess.check_output(
                [str(ts_exe), "ip", "-4"],
                stderr=subprocess.DEVNULL,
                timeout=2,
                text=True,
            ).strip()
            first = out.splitlines()[0].strip() if out else ""
            if first.startswith("100."):
                return first
        except Exception:
            pass
    return ""


def is_qwen4_gateway_alive() -> bool:
    try:
        with socket.create_connection(("127.0.0.1", 8088), timeout=0.6):
            return True
    except OSError:
        return False


def detect_gdrive_candidates() -> list[str]:
    candidates: list[Path] = []
    home = Path.home()
    for drive in ("G:", "H:", "I:", "D:", "E:"):
        for folder in ("我的云端硬盘", "My Drive"):
            p = Path(f"{drive}\\{folder}")
            if p.exists() and p.is_dir():
                candidates.append(p / "FP30X-Piano-Scores")
    for sub in ("Google Drive", "我的云端硬盘", "My Drive"):
        p = home / sub
        if p.exists() and p.is_dir():
            candidates.append(p / "FP30X-Piano-Scores")
    # 去重保持顺序
    seen: set[str] = set()
    result: list[str] = []
    for p in candidates:
        s = str(p)
        if s not in seen:
            seen.add(s)
            result.append(s)
    return result


def scan_local_samples() -> list[dict[str, str]]:
    if not SAMPLES_DIR.exists():
        return []
    found = []
    # 主力 mf 层（根目录 88 键全覆盖）
    for ext in ("*.mp3", "*.ogg", "*.wav", "*.flac"):
        for p in sorted(SAMPLES_DIR.glob(ext)):
            found.append(
                {
                    "name": p.stem,
                    "filename": p.name,
                    "layer": "mf",
                    "url": f"assets/samples/{quote(p.name)}",
                }
            )
    # 扩展真实力度层（pp 极弱 / ff 极强）
    for layer in ("pp", "ff"):
        sub = SAMPLES_DIR / layer
        if not sub.exists() or not sub.is_dir():
            continue
        for ext in ("*.mp3", "*.ogg", "*.wav", "*.flac"):
            for p in sorted(sub.glob(ext)):
                found.append(
                    {
                        "name": p.stem,
                        "filename": p.name,
                        "layer": layer,
                        "url": f"assets/samples/{layer}/{quote(p.name)}",
                    }
                )
    return found


class StudioRequestHandler(BaseHTTPRequestHandler):
    server_version = "FP30XPianoStudio/1.0"

    def log_message(self, format: str, *args: Any) -> None:
        # 仅记录 API 写操作或错误，保持终端整洁
        if args and str(args[1]).startswith(("4", "5")):
            super().log_message(format, *args)

    def send_json(self, payload: Any, status: int = HTTPStatus.OK) -> None:
        raw = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(raw)

    def send_error_json(self, message: str, status: int = HTTPStatus.BAD_REQUEST) -> None:
        self.send_json({"ok": False, "error": message}, status=status)

    def read_json_body(self) -> dict[str, Any]:
        length = int(self.headers.get("Content-Length", "0") or "0")
        if length <= 0:
            return {}
        if length > 2 * 1024 * 1024:
            raise ValueError("请求体过大")
        raw = self.rfile.read(length)
        data = json.loads(raw.decode("utf-8"))
        if not isinstance(data, dict):
            raise ValueError("请求体必须是 JSON 对象")
        return data

    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path

        if path.startswith("/api/"):
            self.handle_api_get(path, parse_qs(parsed.query))
            return

        self.serve_static(path)

    def do_POST(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path
        if not path.startswith("/api/"):
            self.send_error_json("不支持的路径", HTTPStatus.NOT_FOUND)
            return
        self.handle_api_post(path, parse_qs(parsed.query))

    def do_PUT(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path
        if path == "/api/settings":
            try:
                body = self.read_json_body()
                with db.get_conn() as conn:
                    settings = db.update_settings(conn, body)
                self.send_json({"ok": True, "settings": settings})
            except Exception as exc:
                self.send_error_json(str(exc))
            return
        self.send_error_json("不支持的 PUT 路径", HTTPStatus.NOT_FOUND)

    def do_PATCH(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path
        if path.startswith("/api/"):
            self.handle_api_patch(path)
            return
        self.send_error_json("不支持的 PATCH 路径", HTTPStatus.NOT_FOUND)

    def do_DELETE(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path
        if path.startswith("/api/"):
            self.handle_api_delete(path)
            return
        self.send_error_json("不支持的 DELETE 路径", HTTPStatus.NOT_FOUND)

    # ---------------- API GET ----------------
    def handle_api_get(self, path: str, query: dict[str, list[str]]) -> None:
        try:
            if path == "/api/health":
                self.send_json({"ok": True, "service": "fp30x-piano-studio"})
                return

            if path == "/api/bootstrap":
                with db.get_conn() as conn:
                    settings = db.get_settings(conn)
                    remind_days = int(settings.get("review_remind_days", "10") or "10")
                    data = {
                        "ok": True,
                        "settings": settings,
                        "pieces": db.list_pieces(conn),
                        "calendar": db.get_calendar_and_streak(conn),
                        "reminders": db.get_review_reminders(conn, remind_days),
                        "quiz_stats": db.get_quiz_stats(conn),
                        "scores": db.list_scores(conn),
                        "mounted_scores": scan_mounted_scores(settings),
                        "network": self.get_network_payload(),
                        "gdrive_candidates": detect_gdrive_candidates(),
                        "local_samples": scan_local_samples(),
                    }
                self.send_json(data)
                return

            if path == "/api/settings":
                with db.get_conn() as conn:
                    self.send_json(
                        {
                            "ok": True,
                            "settings": db.get_settings(conn),
                            "gdrive_candidates": detect_gdrive_candidates(),
                        }
                    )
                return

            if path == "/api/network-info":
                self.send_json({"ok": True, **self.get_network_payload()})
                return

            if path == "/api/samples":
                self.send_json({"ok": True, "samples": scan_local_samples()})
                return

            if path == "/api/pieces":
                with db.get_conn() as conn:
                    self.send_json({"ok": True, "pieces": db.list_pieces(conn)})
                return

            m_logs = re.fullmatch(r"/api/pieces/(\d+)/logs", path)
            if m_logs:
                piece_id = int(m_logs.group(1))
                with db.get_conn() as conn:
                    self.send_json({"ok": True, "logs": db.get_piece_logs(conn, piece_id)})
                return

            if path == "/api/calendar":
                with db.get_conn() as conn:
                    self.send_json({"ok": True, **db.get_calendar_and_streak(conn)})
                return

            if path == "/api/quiz/stats":
                with db.get_conn() as conn:
                    self.send_json({"ok": True, **db.get_quiz_stats(conn)})
                return

            if path == "/api/scores":
                with db.get_conn() as conn:
                    settings = db.get_settings(conn)
                    self.send_json(
                        {
                            "ok": True,
                            "scores": db.list_scores(conn),
                            "mounted_scores": scan_mounted_scores(settings),
                        }
                    )
                return

            m_mount = re.fullmatch(r"/api/mounted-scores/([a-f0-9]{12})/file", path)
            if m_mount:
                token = m_mount.group(1)
                if token not in MOUNTED_SCORE_INDEX:
                    with db.get_conn() as conn:
                        scan_mounted_scores(db.get_settings(conn))
                pdf_path = MOUNTED_SCORE_INDEX.get(token)
                if not pdf_path or not pdf_path.exists() or not pdf_path.is_file():
                    self.send_error_json("挂载的本地乐谱文件不存在", HTTPStatus.NOT_FOUND)
                    return
                content = pdf_path.read_bytes()
                self.send_response(HTTPStatus.OK)
                self.send_header("Content-Type", "application/pdf")
                self.send_header("Content-Length", str(len(content)))
                self.send_header("Cache-Control", "private, max-age=300")
                self.end_headers()
                self.wfile.write(content)
                return

            if path == "/api/imslp/search":
                q = (query.get("q", [""])[0] or "").strip()
                self.send_json(search_imslp_catalog(q))
                return

            if path == "/api/roulette/history":
                with db.get_conn() as conn:
                    self.send_json({"ok": True, "items": db.list_request_history(conn)})
                return

            if path == "/api/sync/export":
                with db.get_conn() as conn:
                    snap = db.export_sync_snapshot(conn)
                raw = json.dumps(snap, ensure_ascii=False, indent=2).encode("utf-8")
                self.send_response(HTTPStatus.OK)
                self.send_header("Content-Type", "application/json; charset=utf-8")
                self.send_header("Content-Length", str(len(raw)))
                self.send_header("Content-Disposition", 'attachment; filename="fp30x-sync.json"')
                self.send_header("Cache-Control", "no-store")
                self.end_headers()
                self.wfile.write(raw)
                return

            m_file = re.fullmatch(r"/api/scores/(\d+)/file", path)
            if m_file:
                score_id = int(m_file.group(1))
                download = query.get("download", ["0"])[0] == "1"
                self.serve_score_pdf(score_id, download=download)
                return

            self.send_error_json("接口不存在", HTTPStatus.NOT_FOUND)
        except Exception as exc:
            self.send_error_json(f"请求处理失败：{exc}", HTTPStatus.INTERNAL_SERVER_ERROR)

    # ---------------- API POST ----------------
    def handle_api_post(self, path: str, query: dict[str, list[str]]) -> None:
        try:
            if path == "/api/pieces":
                body = self.read_json_body()
                title = str(body.get("title", "")).strip()
                if not title:
                    self.send_error_json("曲目名称不能为空")
                    return
                composer = str(body.get("composer", "")).strip()
                category = str(body.get("category", "classical_mini")).strip()
                if category not in ("czerny849", "classical_mini", "repertoire"):
                    category = "classical_mini"
                key_sig = str(body.get("key_signature", "C 大调")).strip() or "C 大调"
                status = str(body.get("status", "new")).strip()
                if status not in ("new", "hands_separate", "tempo_building", "mastered"):
                    status = "new"
                current_bpm = max(0, min(260, int(body.get("current_bpm", 0) or 0)))
                target_bpm = max(30, min(260, int(body.get("target_bpm", 100) or 100)))
                notes = str(body.get("notes", "")).strip()
                last_measure = str(body.get("last_measure", "")).strip()
                ts = db.now_iso()
                with db.get_conn() as conn:
                    c_uid = str(body.get("client_uid") or f"piece:{title}|{composer}")
                    cur = conn.execute(
                        """
                        INSERT INTO pieces (
                            client_uid, title, composer, category, key_signature, status,
                            current_bpm, target_bpm, last_measure, notes, created_at, updated_at
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                        """,
                        (
                            c_uid,
                            title,
                            composer,
                            category,
                            key_sig,
                            status,
                            current_bpm,
                            target_bpm,
                            last_measure,
                            notes,
                            ts,
                            ts,
                        ),
                    )
                    piece_id = cur.lastrowid
                    pieces = db.list_pieces(conn)
                self.send_json({"ok": True, "id": piece_id, "pieces": pieces}, HTTPStatus.CREATED)
                return

            m_log = re.fullmatch(r"/api/pieces/(\d+)/logs", path)
            if m_log:
                piece_id = int(m_log.group(1))
                body = self.read_json_body()
                duration = max(1, min(360, int(body.get("duration_minutes", 10) or 10)))
                bpm_raw = body.get("bpm")
                bpm = max(20, min(260, int(bpm_raw))) if bpm_raw not in (None, "", 0, "0") else None
                stopped_at = str(body.get("stopped_at", "")).strip()
                memo = str(body.get("memo", "")).strip()
                new_status = body.get("status")
                practiced_on = str(body.get("practiced_on", db.today_str())).strip() or db.today_str()
                ts = db.now_iso()

                with db.get_conn() as conn:
                    piece = conn.execute("SELECT * FROM pieces WHERE id = ?", (piece_id,)).fetchone()
                    if not piece:
                        self.send_error_json("曲目不存在", HTTPStatus.NOT_FOUND)
                        return

                    conn.execute(
                        """
                        INSERT INTO practice_logs (
                            client_uid, piece_id, log_type, duration_minutes, bpm,
                            stopped_at, memo, practiced_on, created_at
                        ) VALUES (?, ?, 'piece', ?, ?, ?, ?, ?, ?)
                        """,
                        (str(body.get("client_uid") or uuid.uuid4()), piece_id, duration, bpm, stopped_at, memo, practiced_on, ts),
                    )

                    updated_bpm = bpm if bpm is not None else piece["current_bpm"]
                    updated_measure = stopped_at if stopped_at else piece["last_measure"]
                    updated_status = (
                        new_status
                        if new_status in ("new", "hands_separate", "tempo_building", "mastered")
                        else piece["status"]
                    )
                    conn.execute(
                        """
                        UPDATE pieces
                        SET current_bpm = ?,
                            last_measure = ?,
                            status = ?,
                            total_minutes = total_minutes + ?,
                            last_practiced_at = ?,
                            updated_at = ?
                        WHERE id = ?
                        """,
                        (
                            updated_bpm,
                            updated_measure,
                            updated_status,
                            duration,
                            ts,
                            ts,
                            piece_id,
                        ),
                    )
                    settings = db.get_settings(conn)
                    remind_days = int(settings.get("review_remind_days", "10") or "10")
                    payload = {
                        "ok": True,
                        "pieces": db.list_pieces(conn),
                        "logs": db.get_piece_logs(conn, piece_id),
                        "calendar": db.get_calendar_and_streak(conn),
                        "reminders": db.get_review_reminders(conn, remind_days),
                    }
                self.send_json(payload, HTTPStatus.CREATED)
                return

            if path == "/api/quiz/attempt":
                body = self.read_json_body()
                level = max(1, min(5, int(body.get("level", 1) or 1)))
                clef = str(body.get("clef", "treble"))
                key_sig = str(body.get("key_sig", "C"))
                prompt_id = str(body.get("prompt_id", "")).strip()
                note_label = str(body.get("note_label", "")).strip()
                midi_notes = body.get("midi_notes", [])
                correct = 1 if body.get("correct") else 0
                reaction_ms = max(50, min(60000, int(body.get("reaction_ms", 1000) or 1000)))
                input_source = str(body.get("input_source", "virtual"))
                if not prompt_id:
                    self.send_error_json("缺少 prompt_id")
                    return
                with db.get_conn() as conn:
                    conn.execute(
                        """
                        INSERT INTO quiz_attempts (
                            client_uid, level, clef, key_sig, prompt_id, midi_notes,
                            note_label, correct, reaction_ms, input_source, created_at
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                        """,
                        (
                            str(body.get("client_uid") or uuid.uuid4()),
                            level,
                            clef,
                            key_sig,
                            prompt_id,
                            json.dumps(midi_notes),
                            note_label,
                            correct,
                            reaction_ms,
                            input_source,
                            db.now_iso(),
                        ),
                    )
                    stats = db.get_quiz_stats(conn)
                self.send_json({"ok": True, "quiz_stats": stats})
                return

            if path == "/api/quiz/session":
                body = self.read_json_body()
                duration = max(1, min(120, int(body.get("duration_minutes", 3) or 3)))
                memo = str(body.get("memo", "识谱特训打卡")).strip()
                with db.get_conn() as conn:
                    conn.execute(
                        """
                        INSERT INTO practice_logs (
                            client_uid, piece_id, log_type, duration_minutes, bpm,
                            stopped_at, memo, practiced_on, created_at
                        ) VALUES (?, NULL, 'quiz', ?, NULL, '', ?, ?, ?)
                        """,
                        (str(body.get("client_uid") or uuid.uuid4()), duration, memo, db.today_str(), db.now_iso()),
                    )
                    cal = db.get_calendar_and_streak(conn)
                self.send_json({"ok": True, "calendar": cal})
                return

            if path == "/api/quiz/reset":
                with db.get_conn() as conn:
                    conn.execute("DELETE FROM quiz_attempts")
                    stats = db.get_quiz_stats(conn)
                self.send_json({"ok": True, "quiz_stats": stats})
                return

            if path == "/api/scores/upload":
                self.handle_score_upload(query)
                return

            if path == "/api/scores/sync-gdrive":
                body = self.read_json_body()
                self.handle_sync_gdrive(body)
                return

            if path == "/api/sync/merge":
                body = self.read_json_body()
                with db.get_conn() as conn:
                    result = db.merge_sync_payload(conn, body)
                self.send_json({"ok": True, **result})
                return

            if path == "/api/sync/gdrive-snapshot":
                body = self.read_json_body()
                self.handle_sync_gdrive_snapshot(body)
                return

            if path == "/api/roulette/draw":
                body = self.read_json_body()
                q_text = str(body.get("query", "")).strip()
                allow_large = bool(body.get("allow_large", False))
                force_live = bool(body.get("force_imslp_live", False))
                last_uid = str(body.get("last_uid", "")).strip()
                with db.get_conn() as conn:
                    excluded = db.get_excluded_roulette_uids(conn)
                res = roulette.draw_solo_piano_piece(
                    query=q_text,
                    allow_large=allow_large,
                    force_imslp_live=force_live,
                    exclude_uids=excluded,
                    last_uid=last_uid,
                )
                self.send_json(res, HTTPStatus.OK if res.get("ok") else HTTPStatus.NOT_FOUND)
                return

            if path == "/api/roulette/mark":
                body = self.read_json_body()
                piece = body.get("piece") or {}
                if not isinstance(piece, dict) or not piece.get("title_orig"):
                    self.send_error_json("缺少曲目信息")
                    return
                status = str(body.get("status", "requested")).strip()
                note = str(body.get("note", "")).strip()
                q_text = str(body.get("query", "")).strip()
                with db.get_conn() as conn:
                    item = db.save_request_history(conn, piece, status=status, note=note, query_text=q_text)
                    history = db.list_request_history(conn)
                self.send_json({"ok": True, "item": item, "history": history})
                return

            if path == "/api/roulette/collect":
                body = self.read_json_body()
                piece = body.get("piece") or {}
                if not isinstance(piece, dict) or not piece.get("title_orig"):
                    self.send_error_json("缺少曲目信息")
                    return
                title_zh = str(piece.get("title_zh") or "").strip()
                title_orig = str(piece.get("title_orig") or "").strip()
                full_title = f"{title_zh} ({title_orig})" if title_zh else title_orig
                composer = str(piece.get("composer") or "").strip()
                imslp_url = str(piece.get("imslp_url") or "").strip()
                intro = str(piece.get("intro") or "").strip()
                notes_text = f"IMSLP 乐谱：{imslp_url}\n{intro}".strip()
                ts = db.now_iso()
                c_uid = f"piece:{full_title}|{composer}"
                with db.get_conn() as conn:
                    exist = conn.execute("SELECT id FROM pieces WHERE client_uid = ?", (c_uid,)).fetchone()
                    if exist:
                        piece_id = exist["id"]
                    else:
                        cur = conn.execute(
                            """
                            INSERT INTO pieces (
                                client_uid, title, composer, category, key_signature, status,
                                current_bpm, target_bpm, last_measure, notes, created_at, updated_at
                            ) VALUES (?, ?, ?, 'repertoire', '待定', 'new', 0, 100, '', ?, ?, ?)
                            """,
                            (c_uid, full_title, composer, notes_text, ts, ts),
                        )
                        piece_id = cur.lastrowid
                    db.save_request_history(
                        conn,
                        piece,
                        status=str(body.get("status") or "saved"),
                        note=str(body.get("note") or "已收藏进练琴手账"),
                        added_piece_id=piece_id,
                    )
                    pieces = db.list_pieces(conn)
                    history = db.list_request_history(conn)
                self.send_json({"ok": True, "piece_id": piece_id, "pieces": pieces, "history": history})
                return

            if path == "/api/roulette/enrich":
                body = self.read_json_body()
                piece = body.get("piece") or {}
                if not isinstance(piece, dict) or not piece.get("title_orig"):
                    self.send_error_json("缺少曲目信息")
                    return
                res = roulette.enrich_intro_with_local_qwen4(piece)
                self.send_json(res, HTTPStatus.OK if res.get("ok") else HTTPStatus.SERVICE_UNAVAILABLE)
                return

            if path == "/api/settings/test-gdrive":
                body = self.read_json_body()
                raw_dir = str(body.get("gdrive_sync_dir", "")).strip()
                if not raw_dir:
                    self.send_error_json("请先填写目标同步文件夹路径")
                    return
                target = Path(raw_dir)
                try:
                    target.mkdir(parents=True, exist_ok=True)
                    probe = target / ".fp30x_write_test"
                    probe.write_text("ok", encoding="utf-8")
                    probe.unlink(missing_ok=True)
                    self.send_json({"ok": True, "path": str(target), "message": "同步目录可正常读写"})
                except Exception as exc:
                    self.send_error_json(f"目录无法写入：{exc}")
                return

            self.send_error_json("POST 接口不存在", HTTPStatus.NOT_FOUND)
        except Exception as exc:
            self.send_error_json(f"提交失败：{exc}", HTTPStatus.INTERNAL_SERVER_ERROR)

    # ---------------- API PATCH ----------------
    def handle_api_patch(self, path: str) -> None:
        try:
            m_piece = re.fullmatch(r"/api/pieces/(\d+)", path)
            if m_piece:
                piece_id = int(m_piece.group(1))
                body = self.read_json_body()
                allowed = {
                    "title",
                    "composer",
                    "category",
                    "key_signature",
                    "status",
                    "current_bpm",
                    "target_bpm",
                    "last_measure",
                    "notes",
                    "score_id",
                }
                sets = []
                params: list[Any] = []
                for k, v in body.items():
                    if k in allowed:
                        sets.append(f"{k} = ?")
                        params.append(v)
                if not sets:
                    self.send_error_json("没有可更新的字段")
                    return
                sets.append("updated_at = ?")
                params.append(db.now_iso())
                params.append(piece_id)

                with db.get_conn() as conn:
                    conn.execute(f"UPDATE pieces SET {', '.join(sets)} WHERE id = ?", params)
                    settings = db.get_settings(conn)
                    remind_days = int(settings.get("review_remind_days", "10") or "10")
                    self.send_json(
                        {
                            "ok": True,
                            "pieces": db.list_pieces(conn),
                            "reminders": db.get_review_reminders(conn, remind_days),
                        }
                    )
                return

            m_score = re.fullmatch(r"/api/scores/(\d+)", path)
            if m_score:
                score_id = int(m_score.group(1))
                body = self.read_json_body()
                sets = []
                params = []
                for field in ("title", "composer", "category", "page_count", "last_page", "piece_id"):
                    if field in body:
                        sets.append(f"{field} = ?")
                        params.append(body[field])
                if "bookmarks" in body and isinstance(body["bookmarks"], list):
                    sets.append("bookmarks_json = ?")
                    params.append(json.dumps(body["bookmarks"], ensure_ascii=False))
                if not sets:
                    self.send_error_json("没有可更新的乐谱字段")
                    return
                sets.append("updated_at = ?")
                params.append(db.now_iso())
                params.append(score_id)
                with db.get_conn() as conn:
                    conn.execute(f"UPDATE scores SET {', '.join(sets)} WHERE id = ?", params)
                    self.send_json({"ok": True, "scores": db.list_scores(conn)})
                return

            self.send_error_json("PATCH 接口不存在", HTTPStatus.NOT_FOUND)
        except Exception as exc:
            self.send_error_json(f"更新失败：{exc}", HTTPStatus.INTERNAL_SERVER_ERROR)

    # ---------------- API DELETE ----------------
    def handle_api_delete(self, path: str) -> None:
        try:
            m_piece = re.fullmatch(r"/api/pieces/(\d+)", path)
            if m_piece:
                piece_id = int(m_piece.group(1))
                with db.get_conn() as conn:
                    conn.execute("DELETE FROM pieces WHERE id = ?", (piece_id,))
                    self.send_json({"ok": True, "pieces": db.list_pieces(conn)})
                return

            m_score = re.fullmatch(r"/api/scores/(\d+)", path)
            if m_score:
                score_id = int(m_score.group(1))
                with db.get_conn() as conn:
                    row = conn.execute("SELECT filename FROM scores WHERE id = ?", (score_id,)).fetchone()
                    if row:
                        pdf_path = db.SCORES_DIR / row["filename"]
                        pdf_path.unlink(missing_ok=True)
                    conn.execute("DELETE FROM scores WHERE id = ?", (score_id,))
                    self.send_json({"ok": True, "scores": db.list_scores(conn)})
                return

            m_req = re.fullmatch(r"/api/roulette/history/(\d+)", path)
            if m_req:
                req_id = int(m_req.group(1))
                with db.get_conn() as conn:
                    conn.execute("DELETE FROM request_history WHERE id = ?", (req_id,))
                    self.send_json({"ok": True, "history": db.list_request_history(conn)})
                return

            self.send_error_json("DELETE 接口不存在", HTTPStatus.NOT_FOUND)
        except Exception as exc:
            self.send_error_json(f"删除失败：{exc}", HTTPStatus.INTERNAL_SERVER_ERROR)

    # ---------------- Score Upload & Sync ----------------
    def handle_score_upload(self, query: dict[str, list[str]]) -> None:
        length = int(self.headers.get("Content-Length", "0") or "0")
        if length <= 0:
            self.send_error_json("上传文件为空")
            return
        if length > MAX_PDF_BYTES:
            self.send_error_json("单个 PDF 不能超过 60 MB")
            return

        raw_pdf = self.rfile.read(length)
        if not raw_pdf.startswith(b"%PDF"):
            self.send_error_json("文件不是有效的 PDF 格式")
            return

        orig_name = unquote(self.headers.get("X-Score-Filename", "") or query.get("filename", ["score.pdf"])[0])
        title = unquote(self.headers.get("X-Score-Title", "") or query.get("title", [""])[0]).strip()
        composer = unquote(self.headers.get("X-Score-Composer", "") or query.get("composer", [""])[0]).strip()
        category = unquote(self.headers.get("X-Score-Category", "") or query.get("category", ["czerny849"])[0]).strip()
        piece_id_raw = self.headers.get("X-Score-Piece-Id", "") or query.get("piece_id", [""])[0]
        piece_id = int(piece_id_raw) if str(piece_id_raw).isdigit() else None

        if category not in CATEGORY_FOLDER_MAP:
            category = "classical_mini"
        cleaned_title, cleaned_composer = clean_score_metadata(orig_name)
        if not title or title == Path(orig_name).stem:
            title = cleaned_title
        if not composer and cleaned_composer:
            composer = cleaned_composer

        digest = hashlib.sha1(raw_pdf[:4096] + str(length).encode() + db.now_iso().encode()).hexdigest()[:10]
        safe_stem = sanitize_filename(Path(orig_name).stem, fallback="score")
        stored_name = f"{digest}_{safe_stem}.pdf"
        db.SCORES_DIR.mkdir(parents=True, exist_ok=True)
        dest_path = db.SCORES_DIR / stored_name
        dest_path.write_bytes(raw_pdf)

        ts = db.now_iso()
        with db.get_conn() as conn:
            cur = conn.execute(
                """
                INSERT INTO scores (
                    title, composer, category, filename, original_name,
                    file_size, piece_id, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (title, composer, category, stored_name, orig_name, len(raw_pdf), piece_id, ts, ts),
            )
            score_id = cur.lastrowid
            if piece_id:
                conn.execute("UPDATE pieces SET score_id = ?, updated_at = ? WHERE id = ?", (score_id, ts, piece_id))
            scores = db.list_scores(conn)
        self.send_json({"ok": True, "id": score_id, "scores": scores}, HTTPStatus.CREATED)

    def handle_sync_gdrive(self, body: dict[str, Any]) -> None:
        score_ids = body.get("score_ids")  # 可选列表，为空则同步全部
        override_dir = str(body.get("gdrive_sync_dir", "")).strip()

        with db.get_conn() as conn:
            settings = db.get_settings(conn)
            target_str = override_dir or settings.get("gdrive_sync_dir", "").strip()
            if not target_str:
                self.send_error_json("请先在设置中配置本机 Google Drive 同步文件夹路径")
                return
            if override_dir:
                db.update_settings(conn, {"gdrive_sync_dir": override_dir})

            target_root = Path(target_str)
            target_root.mkdir(parents=True, exist_ok=True)

            all_scores = db.list_scores(conn)
            if isinstance(score_ids, list) and score_ids:
                id_set = {int(x) for x in score_ids if str(x).isdigit()}
                selected = [s for s in all_scores if s["id"] in id_set]
            else:
                selected = all_scores

            if not selected:
                self.send_error_json("当前没有可同步的 PDF 乐谱，请先导入乐谱")
                return

            synced_files = []
            ts = db.now_iso()
            for score in selected:
                src = db.SCORES_DIR / score["filename"]
                if not src.exists():
                    continue
                # 若含书签批注且用户希望归入「已标注」，也保留主分类并额外放到对应目录
                folder_name = CATEGORY_FOLDER_MAP.get(score["category"], "古典小曲")
                sub_dir = target_root / folder_name
                sub_dir.mkdir(parents=True, exist_ok=True)

                prefix = f"{score['composer']} - " if score.get("composer") else ""
                clean_name = sanitize_filename(f"{prefix}{score['title']}", fallback=f"score_{score['id']}") + ".pdf"
                dest = sub_dir / clean_name
                shutil.copy2(src, dest)

                # 若有难点标记且主分类不是 annotated，额外同步一份到「已标注」方便 iPad 集中复习
                if score.get("bookmarks") and score["category"] != "annotated":
                    ann_dir = target_root / CATEGORY_FOLDER_MAP["annotated"]
                    ann_dir.mkdir(parents=True, exist_ok=True)
                    shutil.copy2(src, ann_dir / clean_name)

                conn.execute(
                    "UPDATE scores SET synced_at = ?, synced_path = ?, updated_at = ? WHERE id = ?",
                    (ts, str(dest), ts, score["id"]),
                )
                synced_files.append({"id": score["id"], "title": score["title"], "dest": str(dest)})

            # 同步生成 iPad 端可读的批注与难点页码索引
            index_lines = [
                "# FP-30X 古典乐谱同步清单（供 iPad 看谱对照）",
                "",
                f"最近同步时间：{ts}",
                "",
            ]
            for score in all_scores:
                folder = CATEGORY_FOLDER_MAP.get(score["category"], "古典小曲")
                index_lines.append(f"## [{folder}] {score['title']}")
                if score.get("composer"):
                    index_lines.append(f"- 作曲家：{score['composer']}")
                index_lines.append(f"- 上次阅读页码：第 {score.get('last_page', 1)} 页")
                bms = score.get("bookmarks") or []
                if bms:
                    index_lines.append("- 难点页码标记：")
                    for bm in bms:
                        index_lines.append(f"  - 第 {bm.get('page', '?')} 页：{bm.get('label', '难点标记')}")
                index_lines.append("")
            (target_root / "iPad看谱批注清单.md").write_text("\n".join(index_lines), encoding="utf-8")

            updated_scores = db.list_scores(conn)

        self.send_json(
            {
                "ok": True,
                "synced_count": len(synced_files),
                "target_root": str(target_root),
                "synced_files": synced_files,
                "scores": updated_scores,
            }
        )

    def serve_score_pdf(self, score_id: int, download: bool = False) -> None:
        with db.get_conn() as conn:
            row = conn.execute("SELECT * FROM scores WHERE id = ?", (score_id,)).fetchone()
        if not row:
            self.send_error_json("乐谱不存在", HTTPStatus.NOT_FOUND)
            return
        file_path = db.SCORES_DIR / row["filename"]
        if not file_path.exists():
            self.send_error_json("PDF 文件已丢失", HTTPStatus.NOT_FOUND)
            return

        data = file_path.read_bytes()
        disp_name = sanitize_filename(row["title"], fallback="score") + ".pdf"
        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", "application/pdf")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Accept-Ranges", "bytes")
        disp_type = "attachment" if download else "inline"
        self.send_header(
            "Content-Disposition",
            f"{disp_type}; filename=\"score.pdf\"; filename*=UTF-8''{quote(disp_name)}",
        )
        self.end_headers()
        self.wfile.write(data)

    def handle_sync_gdrive_snapshot(self, body: dict[str, Any]) -> None:
        """与 Google Drive 目录里的 fp30x-sync.json 双向合并并写回最新快照。"""
        override_dir = str(body.get("gdrive_sync_dir", "")).strip()
        with db.get_conn() as conn:
            settings = db.get_settings(conn)
            target_str = override_dir or settings.get("gdrive_sync_dir", "").strip()
            if not target_str:
                self.send_error_json("请先在设置中配置本机 Google Drive 同步文件夹路径")
                return
            target_root = Path(target_str)
            target_root.mkdir(parents=True, exist_ok=True)
            snap_file = target_root / "fp30x-sync.json"

            merge_summary = {"added_pieces": 0, "updated_pieces": 0, "added_logs": 0, "added_attempts": 0}
            if snap_file.exists():
                try:
                    incoming = json.loads(snap_file.read_text(encoding="utf-8"))
                    if isinstance(incoming, dict):
                        res = db.merge_sync_payload(conn, incoming)
                        merge_summary = res["summary"]
                except Exception:
                    pass

            latest = db.export_sync_snapshot(conn)
            snap_file.write_text(json.dumps(latest, ensure_ascii=False, indent=2), encoding="utf-8")

        self.send_json(
            {
                "ok": True,
                "snapshot_path": str(snap_file),
                "summary": merge_summary,
                "snapshot": latest,
            }
        )

    def get_network_payload(self) -> dict[str, Any]:
        lan_ip = detect_lan_ip()
        ts_ip = detect_tailscale_ip()
        gw_on = is_qwen4_gateway_alive()
        port = self.server.server_address[1]
        lan_mobile = f"http://{lan_ip}:8088/piano/mobile.html" if gw_on else f"http://{lan_ip}:{port}/mobile.html"
        lan_ipad = f"http://{lan_ip}:8088/piano/ipad.html" if gw_on else f"http://{lan_ip}:{port}/ipad.html"
        remote_mobile = f"http://{ts_ip}:8088/piano/mobile.html" if (gw_on and ts_ip) else ""
        remote_ipad = f"http://{ts_ip}:8088/piano/ipad.html" if (gw_on and ts_ip) else ""
        return {
            "lan_ip": lan_ip,
            "tailscale_ip": ts_ip,
            "qwen4_gateway_active": gw_on,
            "port": port,
            "studio_url": f"http://127.0.0.1:{port}",
            "ipad_url": remote_ipad or lan_ipad,
            "mobile_url": remote_mobile or lan_mobile,
            "lan_mobile_url": lan_mobile,
            "remote_mobile_url": remote_mobile,
        }

    # ---------------- Static Files ----------------
    def serve_static(self, req_path: str) -> None:
        rel = req_path.lstrip("/")
        if not rel or rel.endswith("/"):
            rel = rel + "index.html"
        target = (WEB_DIR / rel).resolve()
        try:
            target.relative_to(WEB_DIR.resolve())
        except ValueError:
            self.send_error(HTTPStatus.FORBIDDEN, "Forbidden")
            return

        if not target.exists() or not target.is_file():
            self.send_error(HTTPStatus.NOT_FOUND, "Not Found")
            return

        ctype, _ = mimetypes.guess_type(str(target))
        if target.suffix in (".js", ".mjs"):
            ctype = "application/javascript; charset=utf-8"
        elif target.suffix == ".css":
            ctype = "text/css; charset=utf-8"
        elif target.suffix == ".html":
            ctype = "text/html; charset=utf-8"
        elif target.suffix == ".svg":
            ctype = "image/svg+xml"
        elif target.suffix == ".webmanifest":
            ctype = "application/manifest+json; charset=utf-8"
        elif target.suffix == ".png":
            ctype = "image/png"
        elif target.suffix == ".mp3":
            ctype = "audio/mpeg"
        elif target.suffix == ".ogg":
            ctype = "audio/ogg"
        elif target.suffix in (".mid", ".midi"):
            ctype = "audio/midi"
        elif not ctype:
            ctype = "application/octet-stream"

        content = target.read_bytes()
        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(content)))
        if "/assets/samples/" in req_path or "/assets/demos/" in req_path:
            self.send_header("Cache-Control", "public, max-age=604800, immutable")
        elif "/vendor/" in req_path:
            self.send_header("Cache-Control", "public, max-age=86400")
        else:
            self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        self.wfile.write(content)


def main() -> None:
    parser = argparse.ArgumentParser(description="FP-30X Piano Studio 本地服务端")
    parser.add_argument("--host", default="0.0.0.0", help="监听地址，默认 0.0.0.0（支持局域网 iPad 访问）")
    parser.add_argument("--port", type=int, default=8765, help="监听端口，默认 8765")
    args = parser.parse_args()

    db.init_db()
    lan_ip = detect_lan_ip()
    httpd = ThreadingHTTPServer((args.host, args.port), StudioRequestHandler)
    print(f"[FP-30X Studio] 本地工作台：http://127.0.0.1:{args.port}", flush=True)
    print(f"[FP-30X Studio] Android 手机端：http://{lan_ip}:{args.port}/mobile.html", flush=True)
    print(f"[FP-30X Studio] iPad 伴侣页：http://{lan_ip}:{args.port}/ipad.html", flush=True)
    print("[FP-30X Studio] 按 Ctrl+C 停止服务。", flush=True)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\n[FP-30X Studio] 服务已停止。", flush=True)
    finally:
        httpd.server_close()


if __name__ == "__main__":
    main()
