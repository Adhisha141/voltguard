import json
import asyncio
from typing import Set
from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from engine import VoltGuardEngine
from models import ControlAction, init_db, get_history_summary

app = FastAPI(title="VOLTGUARD Smart Microgrid & EV Load Balancer")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

init_db()
engine = VoltGuardEngine()
connected_clients: Set[WebSocket] = set()


async def simulation_loop():
    while True:
        payload = engine.step()
        if connected_clients:
            message = json.dumps(payload)
            stale = []
            for ws in list(connected_clients):
                try:
                    await ws.send_text(message)
                except Exception:
                    stale.append(ws)
            for ws in stale:
                connected_clients.discard(ws)
        await asyncio.sleep(1.0)


@app.on_event("startup")
async def startup_event():
    asyncio.create_task(simulation_loop())


@app.get("/api/health")
def health():
    return {"status": "online", "history": get_history_summary()}


@app.post("/api/control")
def control(cmd: ControlAction):
    if cmd.action == "TOGGLE_RUN":
        engine.running = not engine.running
    elif cmd.action == "SET_SPEED" and cmd.value:
        engine.speed = int(cmd.value)
    elif cmd.action == "TOGGLE_MODE":
        engine.smart_mode = not engine.smart_mode
        mode_name = "SMART AI PRIORITY + LOAD BALANCER" if engine.smart_mode else "UNCONTROLLED NAIVE MODE"
        engine._push_log("MODE", f"Switched dispatch kernel to {mode_name}.")
    elif cmd.action == "SET_LIMIT" and cmd.value:
        engine.transformer_limit_kw = float(cmd.value)
        engine._push_log("LIMIT", f"Transformer hard ceiling updated to {engine.transformer_limit_kw:.0f} kW.")
    elif cmd.action == "SCENARIO" and cmd.scenario:
        engine.apply_scenario(cmd.scenario)
    elif cmd.action in ("BOOST_PRIORITY", "REDUCE_DEPARTURE", "TOGGLE_PLUG") and cmd.bay_id:
        engine.handle_bay_action(cmd.action, cmd.bay_id)
    return {"ok": True}


@app.websocket("/ws/telemetry")
async def websocket_endpoint(websocket: WebSocket):
    await websocket.accept()
    connected_clients.add(websocket)
    try:
        await websocket.send_text(json.dumps(engine.step()))
        while True:
            raw = await websocket.receive_text()
            data = json.loads(raw)
            control(ControlAction(**data))
    except WebSocketDisconnect:
        connected_clients.discard(websocket)
    except Exception:
        connected_clients.discard(websocket)
