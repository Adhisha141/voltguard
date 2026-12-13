import sqlite3
from datetime import datetime
from typing import Optional
from pydantic import BaseModel

DB_PATH = "voltguard.db"


def init_db():
    conn = sqlite3.connect(DB_PATH)
    c = conn.cursor()
    c.execute("""
        CREATE TABLE IF NOT EXISTS telemetry_events (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            sim_time TEXT,
            event_type TEXT,
            message TEXT,
            transformer_pct REAL,
            cost_saved REAL,
            created_at TEXT
        )
    """)
    c.execute("""
        CREATE TABLE IF NOT EXISTS charging_sessions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            bay_id INTEGER,
            vehicle_model TEXT,
            energy_delivered_kwh REAL,
            final_soc REAL,
            completed_at TEXT
        )
    """)
    conn.commit()
    conn.close()


def log_event_db(sim_time: str, event_type: str, message: str, transformer_pct: float, cost_saved: float):
    try:
        conn = sqlite3.connect(DB_PATH)
        c = conn.cursor()
        c.execute(
            "INSERT INTO telemetry_events (sim_time, event_type, message, transformer_pct, cost_saved, created_at) VALUES (?, ?, ?, ?, ?, ?)",
            (sim_time, event_type, message, round(transformer_pct, 1), round(cost_saved, 2), datetime.utcnow().isoformat()),
        )
        conn.commit()
        conn.close()
    except Exception:
        pass


def log_session_db(bay_id: int, vehicle_model: str, energy_delivered_kwh: float, final_soc: float):
    try:
        conn = sqlite3.connect(DB_PATH)
        c = conn.cursor()
        c.execute(
            "INSERT INTO charging_sessions (bay_id, vehicle_model, energy_delivered_kwh, final_soc, completed_at) VALUES (?, ?, ?, ?, ?)",
            (bay_id, vehicle_model, round(energy_delivered_kwh, 2), round(final_soc, 1), datetime.utcnow().isoformat()),
        )
        conn.commit()
        conn.close()
    except Exception:
        pass


def get_history_summary():
    conn = sqlite3.connect(DB_PATH)
    c = conn.cursor()
    c.execute("SELECT COUNT(*), COALESCE(SUM(energy_delivered_kwh), 0) FROM charging_sessions")
    sessions_count, total_kwh = c.fetchone()
    c.execute("SELECT COUNT(*) FROM telemetry_events WHERE event_type = 'OVERLOAD'")
    overload_count = c.fetchone()[0]
    conn.close()
    return {
        "completed_sessions": sessions_count,
        "total_energy_delivered_kwh": round(total_kwh, 2),
        "transformer_overload_events": overload_count,
    }


class ControlAction(BaseModel):
    action: str
    bay_id: Optional[int] = None
    value: Optional[float] = None
    mode: Optional[str] = None
    scenario: Optional[str] = None
