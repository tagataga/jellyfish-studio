"""FP-30X Piano Studio SQLite 持久化层（纯 Python 标准库）。"""

from __future__ import annotations

import json
import sqlite3
import uuid
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Any

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
SCORES_DIR = DATA_DIR / "scores"
DB_PATH = DATA_DIR / "studio.db"

DEFAULT_SETTINGS: dict[str, str] = {
    "gdrive_sync_dir": "",
    "review_remind_days": "10",
    "page_turn_midi_note": "21",  # A0（FP-30X 最低音）
    "page_turn_pedal_double_tap": "1",
    "keyboard_octave_offset": "0",
    "audio_profile": "steinway_grand",
    "daily_quiz_goal_minutes": "3",
}

# 车尔尼 Op. 849（流畅练习曲 30 首）预置目录，含常见调性与参考目标速度
CZERNY_849_SEED: list[tuple[int, str, str, int, str]] = [
    (1, "Czerny Op.849 No.1", "C 大调", 116, "右手顺畅五指音阶跑动，左手轻巧和弦支撑"),
    (2, "Czerny Op.849 No.2", "G 大调", 112, "双手交替分解和弦与右手快速级进"),
    (3, "Czerny Op.849 No.3", "C 大调", 108, "右手音阶与均匀连奏，注意大指穿指平稳"),
    (4, "Czerny Op.849 No.4", "G 大调", 104, "右手半音阶与轻盈跳音对比"),
    (5, "Czerny Op.849 No.5", "C 大调", 112, "三连音流动性与左手低音稳拍"),
    (6, "Czerny Op.849 No.6", "C 大调", 120, "右手快速音阶跑句与左手柱式和弦"),
    (7, "Czerny Op.849 No.7", "D 大调", 112, "二升调号反应与手指独立颗粒感"),
    (8, "Czerny Op.849 No.8", "C 大调", 108, "左手阿尔贝蒂低音与右手灵巧经过句"),
    (9, "Czerny Op.849 No.9", "F 大调", 116, "一降调号（Bb），右手连贯琶音与移位"),
    (10, "Czerny Op.849 No.10", "C 大调", 104, "装饰音与倚音清晰度，保持节拍不抢拍"),
    (11, "Czerny Op.849 No.11", "G 大调", 116, "左手流畅跑动强化，注意双耳平衡避免压右手"),
    (12, "Czerny Op.849 No.12", "C 大调", 116, "右手快速重复音与轮指换指均匀度"),
    (13, "Czerny Op.849 No.13", "F 大调", 108, "切分与弱拍重音控制，右手轻盈上行"),
    (14, "Czerny Op.849 No.14", "A 小调", 112, "和声小调 #G 临时变音记号与双手交替"),
    (15, "Czerny Op.849 No.15", "C 大调", 116, "宽跨度分解和弦，手腕顺势画弧放松"),
    (16, "Czerny Op.849 No.16", "C 大调", 108, "右手三度双音连奏与手臂重量转移"),
    (17, "Czerny Op.849 No.17", "Bb 大调", 112, "二降调号（Bb/Eb），大拇指黑键过渡"),
    (18, "Czerny Op.849 No.18", "C 大调", 120, "快速长音阶上下行，控制渐强渐弱层次"),
    (19, "Czerny Op.849 No.19", "G 大调", 108, "右手旋律与伴奏同手分层（声部控制）"),
    (20, "Czerny Op.849 No.20", "C 大调", 112, "八度内分解与精准跨度落键"),
    (21, "Czerny Op.849 No.21", "A 大调", 116, "三升调号（F#/C#/G#），黑键手感适应"),
    (22, "Czerny Op.849 No.22", "C 大调", 104, "颤音预备练习，4-5 指独立性训练"),
    (23, "Czerny Op.849 No.23", "Eb 大调", 112, "三降调号（Bb/Eb/Ab），长句呼吸感"),
    (24, "Czerny Op.849 No.24", "C 大调", 108, "双手齐奏音阶，检验左右手同步精度"),
    (25, "Czerny Op.849 No.25", "C 大调", 116, "快速跳进与手位提前预备（Look-ahead）"),
    (26, "Czerny Op.849 No.26", "D 大调", 112, "左手大幅分解琶音与右手歌唱性旋律"),
    (27, "Czerny Op.849 No.27", "G 大调", 116, "六连音细腻匀称，防手腕紧张僵硬"),
    (28, "Czerny Op.849 No.28", "F 大调", 112, "弱奏颗粒感（leggiero）与指尖灵敏度"),
    (29, "Czerny Op.849 No.29", "C 大调", 120, "双手快速轮流琶音，像竖琴般连贯衔接"),
    (30, "Czerny Op.849 No.30", "C 大调", 124, "849 收官综合练习：音阶、琶音与辉煌收束"),
]

# 同级别古典解闷小曲预置（方便用户在练 849 之余直接开始记录）
CLASSICAL_MINI_SEED: list[tuple[str, str, str, int, str]] = [
    ("C 大调小前奏曲 BWV 939", "J. S. Bach", "C 大调", 92, "短小精悍，适合每日开手热身与两声部线条听辨"),
    ("二部创意曲 No.1 BWV 772", "J. S. Bach", "C 大调", 88, "经典复调入门，强化低音谱号与左手独立读谱"),
    ("阿拉伯风格曲 Op.100 No.2", "F. Burgmüller", "A 小调", 120, "节奏明快解闷，右手快速 16 分音符与左手断奏呼应"),
    ("吉姆诺佩蒂 No.1 (Gymnopédie No.1)", "E. Satie", "D 大调", 72, "深夜放松神曲，练习左手柔和伴奏与延音踏板干净切换"),
    ("A 大调前奏曲 Op.28 No.7", "F. Chopin", "A 大调", 68, "仅 16 小节，三升号识谱与歌唱性柔美音色练习"),
    ("快乐的农夫 Op.68 No.10", "R. Schumann", "F 大调", 104, "左手主旋律专项！极佳的低音谱表实弹训练曲"),
]


def now_iso() -> str:
    return datetime.now().isoformat(timespec="seconds")


def today_str() -> str:
    return date.today().isoformat()


def get_conn() -> sqlite3.Connection:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    SCORES_DIR.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA journal_mode = WAL")
    return conn


def init_db() -> None:
    with get_conn() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS pieces (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                client_uid TEXT,
                title TEXT NOT NULL,
                composer TEXT NOT NULL DEFAULT '',
                category TEXT NOT NULL DEFAULT 'classical_mini',
                opus_no INTEGER,
                key_signature TEXT NOT NULL DEFAULT 'C 大调',
                status TEXT NOT NULL DEFAULT 'new',
                current_bpm INTEGER NOT NULL DEFAULT 0,
                target_bpm INTEGER NOT NULL DEFAULT 100,
                last_measure TEXT NOT NULL DEFAULT '',
                notes TEXT NOT NULL DEFAULT '',
                total_minutes INTEGER NOT NULL DEFAULT 0,
                last_practiced_at TEXT,
                score_id INTEGER,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS practice_logs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                client_uid TEXT,
                piece_id INTEGER,
                log_type TEXT NOT NULL DEFAULT 'piece',
                duration_minutes INTEGER NOT NULL DEFAULT 0,
                bpm INTEGER,
                stopped_at TEXT NOT NULL DEFAULT '',
                memo TEXT NOT NULL DEFAULT '',
                practiced_on TEXT NOT NULL,
                created_at TEXT NOT NULL,
                FOREIGN KEY (piece_id) REFERENCES pieces(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS quiz_attempts (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                client_uid TEXT,
                level INTEGER NOT NULL,
                clef TEXT NOT NULL,
                key_sig TEXT NOT NULL DEFAULT 'C',
                prompt_id TEXT NOT NULL,
                midi_notes TEXT NOT NULL,
                note_label TEXT NOT NULL,
                correct INTEGER NOT NULL,
                reaction_ms INTEGER NOT NULL,
                input_source TEXT NOT NULL DEFAULT 'virtual',
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS scores (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                title TEXT NOT NULL,
                composer TEXT NOT NULL DEFAULT '',
                category TEXT NOT NULL DEFAULT 'czerny849',
                filename TEXT NOT NULL,
                original_name TEXT NOT NULL,
                file_size INTEGER NOT NULL DEFAULT 0,
                page_count INTEGER NOT NULL DEFAULT 0,
                last_page INTEGER NOT NULL DEFAULT 1,
                bookmarks_json TEXT NOT NULL DEFAULT '[]',
                piece_id INTEGER,
                synced_at TEXT,
                synced_path TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                FOREIGN KEY (piece_id) REFERENCES pieces(id) ON DELETE SET NULL
            );

            CREATE TABLE IF NOT EXISTS request_history (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                piece_uid TEXT NOT NULL,
                title_orig TEXT NOT NULL,
                title_zh TEXT NOT NULL DEFAULT '',
                composer TEXT NOT NULL DEFAULT '',
                imslp_url TEXT NOT NULL,
                duration_label TEXT NOT NULL DEFAULT '',
                era TEXT NOT NULL DEFAULT '',
                intro TEXT NOT NULL DEFAULT '',
                status TEXT NOT NULL DEFAULT 'requested',
                note TEXT NOT NULL DEFAULT '',
                query_text TEXT NOT NULL DEFAULT '',
                added_piece_id INTEGER,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE INDEX IF NOT EXISTS idx_practice_logs_date ON practice_logs(practiced_on);
            CREATE INDEX IF NOT EXISTS idx_practice_logs_piece ON practice_logs(piece_id);
            CREATE INDEX IF NOT EXISTS idx_quiz_attempts_prompt ON quiz_attempts(prompt_id);
            CREATE INDEX IF NOT EXISTS idx_quiz_attempts_created ON quiz_attempts(created_at);
            CREATE INDEX IF NOT EXISTS idx_request_history_uid ON request_history(piece_uid);
            CREATE INDEX IF NOT EXISTS idx_request_history_status ON request_history(status);
            """
        )

        # 平滑迁移：为已存在的旧库补充 client_uid 字段与唯一索引
        for tbl in ("pieces", "practice_logs", "quiz_attempts"):
            cols = {r["name"] for r in conn.execute(f"PRAGMA table_info({tbl})").fetchall()}
            if "client_uid" not in cols:
                conn.execute(f"ALTER TABLE {tbl} ADD COLUMN client_uid TEXT")
            conn.execute(
                f"CREATE UNIQUE INDEX IF NOT EXISTS idx_{tbl}_client_uid ON {tbl}(client_uid) WHERE client_uid IS NOT NULL"
            )

        # 为尚未赋 client_uid 的历史记录补齐稳定标识
        for row in conn.execute("SELECT id, title, composer FROM pieces WHERE client_uid IS NULL").fetchall():
            stable_uid = f"piece:{row['title'].strip()}|{row['composer'].strip()}"
            conn.execute("UPDATE pieces SET client_uid = ? WHERE id = ?", (stable_uid, row["id"]))
        for tbl in ("practice_logs", "quiz_attempts"):
            for row in conn.execute(f"SELECT id FROM {tbl} WHERE client_uid IS NULL").fetchall():
                conn.execute(f"UPDATE {tbl} SET client_uid = ? WHERE id = ?", (str(uuid.uuid4()), row["id"]))

        # 初始化默认设置
        for k, v in DEFAULT_SETTINGS.items():
            conn.execute(
                "INSERT OR IGNORE INTO settings(key, value) VALUES (?, ?)",
                (k, v),
            )

        # 仅当曲目表为空时写入预置目录（绝不生成虚假练琴打卡）
        count = conn.execute("SELECT COUNT(*) FROM pieces").fetchone()[0]
        if count == 0:
            ts = now_iso()
            for opus_no, title, key_sig, target_bpm, note in CZERNY_849_SEED:
                conn.execute(
                    """
                    INSERT INTO pieces (
                        client_uid, title, composer, category, opus_no, key_signature,
                        status, current_bpm, target_bpm, notes, created_at, updated_at
                    ) VALUES (?, ?, ?, 'czerny849', ?, ?, 'new', 0, ?, ?, ?, ?)
                    """,
                    (
                        f"piece:{title}|Carl Czerny",
                        title,
                        "Carl Czerny",
                        opus_no,
                        key_sig,
                        target_bpm,
                        note,
                        ts,
                        ts,
                    ),
                )
            for idx, (title, composer, key_sig, target_bpm, note) in enumerate(
                CLASSICAL_MINI_SEED, start=1
            ):
                conn.execute(
                    """
                    INSERT INTO pieces (
                        client_uid, title, composer, category, opus_no, key_signature,
                        status, current_bpm, target_bpm, notes, created_at, updated_at
                    ) VALUES (?, ?, ?, 'classical_mini', ?, ?, 'new', 0, ?, ?, ?, ?)
                    """,
                    (
                        f"piece:{title}|{composer}",
                        title,
                        composer,
                        idx,
                        key_sig,
                        target_bpm,
                        note,
                        ts,
                        ts,
                    ),
                )


def get_settings(conn: sqlite3.Connection) -> dict[str, str]:
    rows = conn.execute("SELECT key, value FROM settings").fetchall()
    result = dict(DEFAULT_SETTINGS)
    for row in rows:
        result[row["key"]] = row["value"]
    return result


def update_settings(conn: sqlite3.Connection, patch: dict[str, Any]) -> dict[str, str]:
    for key, val in patch.items():
        if key in DEFAULT_SETTINGS:
            conn.execute(
                "INSERT INTO settings(key, value) VALUES (?, ?) "
                "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                (key, str(val)),
            )
    return get_settings(conn)


def list_pieces(conn: sqlite3.Connection) -> list[dict[str, Any]]:
    rows = conn.execute(
        """
        SELECT p.*,
               (SELECT COUNT(*) FROM practice_logs l WHERE l.piece_id = p.id) AS session_count
        FROM pieces p
        ORDER BY
            CASE p.category
                WHEN 'czerny849' THEN 1
                WHEN 'classical_mini' THEN 2
                ELSE 3
            END,
            COALESCE(p.opus_no, 9999),
            p.id
        """
    ).fetchall()
    # 附带每首曲子的最近 16 条 BPM 历史，方便列表/详情绘制提速折线
    log_rows = conn.execute(
        """
        SELECT piece_id, bpm, practiced_on, duration_minutes
        FROM practice_logs
        WHERE piece_id IS NOT NULL AND bpm IS NOT NULL AND bpm > 0
        ORDER BY practiced_on ASC, id ASC
        """
    ).fetchall()
    bpm_map: dict[int, list[dict[str, Any]]] = {}
    for lr in log_rows:
        bpm_map.setdefault(lr["piece_id"], []).append(
            {
                "bpm": lr["bpm"],
                "date": lr["practiced_on"],
                "minutes": lr["duration_minutes"],
            }
        )

    pieces = []
    for r in rows:
        item = dict(r)
        item["bpm_history"] = bpm_map.get(item["id"], [])[-20:]
        pieces.append(item)
    return pieces


def get_piece_logs(conn: sqlite3.Connection, piece_id: int) -> list[dict[str, Any]]:
    rows = conn.execute(
        """
        SELECT * FROM practice_logs
        WHERE piece_id = ?
        ORDER BY practiced_on DESC, id DESC
        LIMIT 60
        """,
        (piece_id,),
    ).fetchall()
    return [dict(r) for r in rows]


def get_calendar_and_streak(conn: sqlite3.Connection, days: int = 84) -> dict[str, Any]:
    today = date.today()
    start_day = today - timedelta(days=days - 1)

    rows = conn.execute(
        """
        SELECT practiced_on,
               SUM(duration_minutes) AS total_minutes,
               SUM(CASE WHEN log_type = 'quiz' THEN 1 ELSE 0 END) AS quiz_sessions,
               SUM(CASE WHEN log_type = 'piece' THEN 1 ELSE 0 END) AS piece_sessions
        FROM practice_logs
        WHERE practiced_on >= ?
        GROUP BY practiced_on
        """,
        (start_day.isoformat(),),
    ).fetchall()
    day_map = {r["practiced_on"]: dict(r) for r in rows}

    # 也把当天只做了识谱单题（还没点结束）纳入活跃统计
    quiz_days = conn.execute(
        """
        SELECT substr(created_at, 1, 10) AS d, COUNT(*) AS cnt
        FROM quiz_attempts
        WHERE substr(created_at, 1, 10) >= ?
        GROUP BY d
        """,
        (start_day.isoformat(),),
    ).fetchall()
    for q in quiz_days:
        d = q["d"]
        if d not in day_map:
            day_map[d] = {
                "practiced_on": d,
                "total_minutes": max(1, round(q["cnt"] / 12)),
                "quiz_sessions": 1,
                "piece_sessions": 0,
            }

    calendar = []
    for i in range(days):
        cur = (start_day + timedelta(days=i)).isoformat()
        info = day_map.get(cur)
        calendar.append(
            {
                "date": cur,
                "minutes": info["total_minutes"] if info else 0,
                "quiz_sessions": info["quiz_sessions"] if info else 0,
                "piece_sessions": info["piece_sessions"] if info else 0,
            }
        )

    # 计算连续打卡天数（从今天或昨天往回推）
    all_active_dates = {
        r["d"]
        for r in conn.execute(
            """
            SELECT practiced_on AS d FROM practice_logs
            UNION
            SELECT substr(created_at, 1, 10) AS d FROM quiz_attempts
            """
        ).fetchall()
        if r["d"]
    }
    streak = 0
    cursor = today
    if cursor.isoformat() not in all_active_dates:
        cursor = today - timedelta(days=1)
    while cursor.isoformat() in all_active_dates:
        streak += 1
        cursor -= timedelta(days=1)

    today_info = day_map.get(today.isoformat(), {})
    today_quiz_count = conn.execute(
        "SELECT COUNT(*) FROM quiz_attempts WHERE substr(created_at, 1, 10) = ?",
        (today.isoformat(),),
    ).fetchone()[0]

    return {
        "calendar": calendar,
        "streak_days": streak,
        "today_minutes": today_info.get("total_minutes", 0),
        "today_quiz_attempts": today_quiz_count,
    }


def get_review_reminders(conn: sqlite3.Connection, remind_days: int) -> list[dict[str, Any]]:
    cutoff = (date.today() - timedelta(days=max(1, remind_days))).isoformat()
    rows = conn.execute(
        """
        SELECT id, title, composer, category, current_bpm, target_bpm, last_practiced_at, last_measure
        FROM pieces
        WHERE status = 'mastered'
          AND last_practiced_at IS NOT NULL
          AND substr(last_practiced_at, 1, 10) <= ?
        ORDER BY last_practiced_at ASC
        LIMIT 6
        """,
        (cutoff,),
    ).fetchall()
    today = date.today()
    reminders = []
    for r in rows:
        item = dict(r)
        try:
            last_d = date.fromisoformat(item["last_practiced_at"][:10])
            item["days_ago"] = (today - last_d).days
        except ValueError:
            item["days_ago"] = remind_days
        reminders.append(item)
    return reminders


def get_quiz_stats(conn: sqlite3.Connection) -> dict[str, Any]:
    rows = conn.execute(
        """
        SELECT prompt_id, clef, note_label, midi_notes,
               COUNT(*) AS attempts,
               SUM(correct) AS correct_count,
               ROUND(AVG(reaction_ms)) AS avg_ms,
               MAX(created_at) AS last_seen
        FROM quiz_attempts
        GROUP BY prompt_id
        ORDER BY attempts DESC
        """
    ).fetchall()

    by_prompt: list[dict[str, Any]] = []
    total_attempts = 0
    total_correct = 0
    weighted_ms_sum = 0.0

    for r in rows:
        attempts = r["attempts"]
        correct = r["correct_count"] or 0
        avg_ms = int(r["avg_ms"] or 0)
        acc = round((correct / attempts) * 100, 1) if attempts else 0.0
        # 弱点得分：错误率高 + 反应慢（超过 1600ms 明显扣分）
        err_rate = 1.0 - (correct / attempts if attempts else 0.0)
        speed_penalty = min(1.5, max(0.0, (avg_ms - 900) / 1800.0))
        weakness_weight = round(1.0 + err_rate * 3.5 + speed_penalty * 2.0, 2)

        total_attempts += attempts
        total_correct += correct
        weighted_ms_sum += avg_ms * attempts

        try:
            midis = json.loads(r["midi_notes"])
        except Exception:
            midis = []

        by_prompt.append(
            {
                "prompt_id": r["prompt_id"],
                "clef": r["clef"],
                "note_label": r["note_label"],
                "midi_notes": midis,
                "attempts": attempts,
                "correct": correct,
                "accuracy": acc,
                "avg_ms": avg_ms,
                "weakness_weight": weakness_weight,
                "last_seen": r["last_seen"],
            }
        )

    weakest = sorted(
        [x for x in by_prompt if x["attempts"] >= 2],
        key=lambda x: (-x["weakness_weight"], -x["avg_ms"]),
    )[:10]

    # 按谱号汇总，方便一眼看到「低音谱号 vs 高音谱号」差距
    clef_rows = conn.execute(
        """
        SELECT clef,
               COUNT(*) AS attempts,
               SUM(correct) AS correct_count,
               ROUND(AVG(reaction_ms)) AS avg_ms
        FROM quiz_attempts
        GROUP BY clef
        """
    ).fetchall()
    by_clef = {}
    for cr in clef_rows:
        att = cr["attempts"]
        cor = cr["correct_count"] or 0
        by_clef[cr["clef"]] = {
            "attempts": att,
            "accuracy": round((cor / att) * 100, 1) if att else 0.0,
            "avg_ms": int(cr["avg_ms"] or 0),
        }

    return {
        "total_attempts": total_attempts,
        "overall_accuracy": round((total_correct / total_attempts) * 100, 1)
        if total_attempts
        else 0.0,
        "overall_avg_ms": int(round(weighted_ms_sum / total_attempts))
        if total_attempts
        else 0,
        "by_clef": by_clef,
        "by_prompt": by_prompt,
        "weakest": weakest,
    }


def list_scores(conn: sqlite3.Connection) -> list[dict[str, Any]]:
    rows = conn.execute(
        """
        SELECT s.*, p.title AS piece_title
        FROM scores s
        LEFT JOIN pieces p ON p.id = s.piece_id
        ORDER BY s.updated_at DESC, s.id DESC
        """
    ).fetchall()
    scores = []
    for r in rows:
        item = dict(r)
        try:
            item["bookmarks"] = json.loads(item["bookmarks_json"] or "[]")
        except Exception:
            item["bookmarks"] = []
        scores.append(item)
    return scores


def export_sync_snapshot(conn: sqlite3.Connection) -> dict[str, Any]:
    """导出可供 Android PWA 与 Google Drive 双向同步的完整轻量 JSON 快照。"""
    pieces = list_pieces(conn)
    piece_uid_by_id = {p["id"]: p.get("client_uid") for p in pieces}

    logs = []
    for r in conn.execute(
        "SELECT * FROM practice_logs ORDER BY practiced_on DESC, id DESC LIMIT 1000"
    ).fetchall():
        item = dict(r)
        item["piece_uid"] = piece_uid_by_id.get(item.get("piece_id"))
        logs.append(item)

    attempts = []
    for r in conn.execute(
        "SELECT * FROM quiz_attempts ORDER BY created_at DESC, id DESC LIMIT 2500"
    ).fetchall():
        item = dict(r)
        try:
            item["midi_notes"] = json.loads(item["midi_notes"])
        except Exception:
            item["midi_notes"] = []
        attempts.append(item)

    settings = get_settings(conn)
    remind_days = int(settings.get("review_remind_days", "10") or "10")

    return {
        "schema_version": 1,
        "exported_at": now_iso(),
        "pieces": pieces,
        "practice_logs": logs,
        "quiz_attempts": attempts,
        "quiz_stats": get_quiz_stats(conn),
        "calendar": get_calendar_and_streak(conn),
        "reminders": get_review_reminders(conn, remind_days),
        "scores": list_scores(conn),
    }


def merge_sync_payload(conn: sqlite3.Connection, payload: dict[str, Any]) -> dict[str, Any]:
    """
    幂等双向合并来自 Android 端或 Google Drive 快照的数据：
    - pieces: 按 client_uid 匹配，较新 updated_at 胜出（LWW）
    - practice_logs & quiz_attempts: 按 client_uid 幂等去重插入（绝不重复累加）
    """
    added_pieces = 0
    updated_pieces = 0
    added_logs = 0
    added_attempts = 0
    touched_piece_ids: set[int] = set()

    # 1. 合并曲目
    uid_to_id: dict[str, int] = {}
    for row in conn.execute("SELECT id, client_uid, updated_at FROM pieces").fetchall():
        if row["client_uid"]:
            uid_to_id[row["client_uid"]] = row["id"]

    for p in payload.get("pieces") or []:
        if not isinstance(p, dict):
            continue
        title = str(p.get("title", "")).strip()
        if not title:
            continue
        composer = str(p.get("composer", "")).strip()
        c_uid = str(p.get("client_uid") or f"piece:{title}|{composer}").strip()
        in_updated = str(p.get("updated_at") or p.get("created_at") or now_iso())
        in_created = str(p.get("created_at") or in_updated)

        existing = conn.execute("SELECT * FROM pieces WHERE client_uid = ?", (c_uid,)).fetchone()
        if not existing:
            cur = conn.execute(
                """
                INSERT INTO pieces (
                    client_uid, title, composer, category, opus_no, key_signature,
                    status, current_bpm, target_bpm, last_measure, notes,
                    total_minutes, last_practiced_at, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    c_uid,
                    title,
                    composer,
                    str(p.get("category") or "classical_mini"),
                    p.get("opus_no"),
                    str(p.get("key_signature") or "C 大调"),
                    str(p.get("status") or "new"),
                    int(p.get("current_bpm") or 0),
                    int(p.get("target_bpm") or 100),
                    str(p.get("last_measure") or ""),
                    str(p.get("notes") or ""),
                    int(p.get("total_minutes") or 0),
                    p.get("last_practiced_at"),
                    in_created,
                    in_updated,
                ),
            )
            uid_to_id[c_uid] = cur.lastrowid
            added_pieces += 1
        else:
            uid_to_id[c_uid] = existing["id"]
            if in_updated > (existing["updated_at"] or ""):
                conn.execute(
                    """
                    UPDATE pieces
                    SET title = ?, composer = ?, key_signature = ?, status = ?,
                        current_bpm = ?, target_bpm = ?, last_measure = ?, notes = ?,
                        last_practiced_at = COALESCE(?, last_practiced_at),
                        updated_at = ?
                    WHERE id = ?
                    """,
                    (
                        title,
                        composer,
                        str(p.get("key_signature") or existing["key_signature"]),
                        str(p.get("status") or existing["status"]),
                        int(p.get("current_bpm") if p.get("current_bpm") is not None else existing["current_bpm"]),
                        int(p.get("target_bpm") if p.get("target_bpm") is not None else existing["target_bpm"]),
                        str(p.get("last_measure") if p.get("last_measure") is not None else existing["last_measure"]),
                        str(p.get("notes") if p.get("notes") is not None else existing["notes"]),
                        p.get("last_practiced_at"),
                        in_updated,
                        existing["id"],
                    ),
                )
                updated_pieces += 1

    # 2. 合并练习打卡流水（幂等去重）
    for log in payload.get("practice_logs") or []:
        if not isinstance(log, dict):
            continue
        l_uid = str(log.get("client_uid") or "").strip()
        if not l_uid:
            continue
        piece_uid = str(log.get("piece_uid") or "").strip()
        piece_id = uid_to_id.get(piece_uid) if piece_uid else None
        if piece_id is None and log.get("piece_id") is not None:
            # 尝试按本地 id 校验
            row = conn.execute("SELECT id FROM pieces WHERE id = ?", (log["piece_id"],)).fetchone()
            if row:
                piece_id = row["id"]

        cur = conn.execute(
            """
            INSERT OR IGNORE INTO practice_logs (
                client_uid, piece_id, log_type, duration_minutes, bpm,
                stopped_at, memo, practiced_on, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                l_uid,
                piece_id,
                str(log.get("log_type") or ("piece" if piece_id else "quiz")),
                max(1, int(log.get("duration_minutes") or 1)),
                int(log["bpm"]) if log.get("bpm") not in (None, "", 0, "0") else None,
                str(log.get("stopped_at") or ""),
                str(log.get("memo") or ""),
                str(log.get("practiced_on") or today_str()),
                str(log.get("created_at") or now_iso()),
            ),
        )
        if cur.rowcount > 0:
            added_logs += 1
            if piece_id:
                touched_piece_ids.add(piece_id)

    # 重算新增了流水的曲目累计时长与最近练习时间
    for pid in touched_piece_ids:
        agg = conn.execute(
            """
            SELECT COALESCE(SUM(duration_minutes), 0) AS mins,
                   MAX(created_at) AS last_ts
            FROM practice_logs WHERE piece_id = ?
            """,
            (pid,),
        ).fetchone()
        latest_bpm_row = conn.execute(
            """
            SELECT bpm, stopped_at FROM practice_logs
            WHERE piece_id = ? AND bpm IS NOT NULL AND bpm > 0
            ORDER BY practiced_on DESC, id DESC LIMIT 1
            """,
            (pid,),
        ).fetchone()
        conn.execute(
            """
            UPDATE pieces
            SET total_minutes = MAX(total_minutes, ?),
                last_practiced_at = CASE
                    WHEN last_practiced_at IS NULL OR ? > last_practiced_at THEN ?
                    ELSE last_practiced_at
                END,
                current_bpm = CASE
                    WHEN ? IS NOT NULL AND current_bpm = 0 THEN ?
                    ELSE current_bpm
                END
            WHERE id = ?
            """,
            (
                agg["mins"],
                agg["last_ts"],
                agg["last_ts"],
                latest_bpm_row["bpm"] if latest_bpm_row else None,
                latest_bpm_row["bpm"] if latest_bpm_row else 0,
                pid,
            ),
        )

    # 3. 合并识谱答题记录（幂等去重）
    for att in payload.get("quiz_attempts") or []:
        if not isinstance(att, dict):
            continue
        a_uid = str(att.get("client_uid") or "").strip()
        prompt_id = str(att.get("prompt_id") or "").strip()
        if not a_uid or not prompt_id:
            continue
        midis = att.get("midi_notes", [])
        midi_json = midis if isinstance(midis, str) else json.dumps(midis)
        cur = conn.execute(
            """
            INSERT OR IGNORE INTO quiz_attempts (
                client_uid, level, clef, key_sig, prompt_id, midi_notes,
                note_label, correct, reaction_ms, input_source, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                a_uid,
                max(1, min(5, int(att.get("level") or 1))),
                str(att.get("clef") or "treble"),
                str(att.get("key_sig") or "C"),
                prompt_id,
                midi_json,
                str(att.get("note_label") or ""),
                1 if att.get("correct") else 0,
                max(50, min(60000, int(att.get("reaction_ms") or 1000))),
                str(att.get("input_source") or "mobile"),
                str(att.get("created_at") or now_iso()),
            ),
        )
        if cur.rowcount > 0:
            added_attempts += 1

    return {
        "summary": {
            "added_pieces": added_pieces,
            "updated_pieces": updated_pieces,
            "added_logs": added_logs,
            "added_attempts": added_attempts,
        },
        "snapshot": export_sync_snapshot(conn),
    }


# ---------------- 点歌台历史与防重抽 ----------------
def list_request_history(conn: sqlite3.Connection, limit: int = 80) -> list[dict[str, Any]]:
    rows = conn.execute(
        "SELECT * FROM request_history ORDER BY updated_at DESC, id DESC LIMIT ?",
        (limit,),
    ).fetchall()
    return [dict(r) for r in rows]


def get_excluded_roulette_uids(conn: sqlite3.Connection) -> set[str]:
    rows = conn.execute(
        "SELECT DISTINCT piece_uid FROM request_history WHERE status IN ('requested', 'skipped')"
    ).fetchall()
    return {str(r["piece_uid"]) for r in rows if r["piece_uid"]}


def save_request_history(
    conn: sqlite3.Connection,
    piece: dict[str, Any],
    status: str = "requested",
    note: str = "",
    query_text: str = "",
    added_piece_id: int | None = None,
) -> dict[str, Any]:
    uid = str(piece.get("uid") or "").strip()
    if not uid:
        uid = f"custom:{piece.get('title_orig', '')}|{piece.get('composer', '')}"
    if status not in ("requested", "skipped", "saved"):
        status = "requested"
    ts = now_iso()
    existing = conn.execute(
        "SELECT * FROM request_history WHERE piece_uid = ? ORDER BY id DESC LIMIT 1",
        (uid,),
    ).fetchone()
    if existing:
        next_note = note if note else existing["note"]
        next_piece_id = added_piece_id if added_piece_id is not None else existing["added_piece_id"]
        next_intro = str(piece.get("intro") or "").strip() or existing["intro"]
        conn.execute(
            """
            UPDATE request_history
            SET status = ?, note = ?, intro = ?, added_piece_id = ?, updated_at = ?
            WHERE id = ?
            """,
            (status, next_note, next_intro, next_piece_id, ts, existing["id"]),
        )
        row = conn.execute("SELECT * FROM request_history WHERE id = ?", (existing["id"],)).fetchone()
        return dict(row)

    cur = conn.execute(
        """
        INSERT INTO request_history (
            piece_uid, title_orig, title_zh, composer, imslp_url,
            duration_label, era, intro, status, note, query_text,
            added_piece_id, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            uid,
            str(piece.get("title_orig") or "").strip(),
            str(piece.get("title_zh") or "").strip(),
            str(piece.get("composer") or "").strip(),
            str(piece.get("imslp_url") or "").strip(),
            str(piece.get("duration_label") or "").strip(),
            str(piece.get("era") or "").strip(),
            str(piece.get("intro") or "").strip(),
            status,
            note.strip(),
            query_text.strip(),
            added_piece_id,
            ts,
            ts,
        ),
    )
    row = conn.execute("SELECT * FROM request_history WHERE id = ?", (cur.lastrowid,)).fetchone()
    return dict(row)


