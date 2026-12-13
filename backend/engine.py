import random
from dataclasses import dataclass
from typing import List, Dict
from forecaster import MicrogridForecaster
from models import log_event_db, log_session_db

EV_CATALOG = [
    ("Tesla Model Y LR", 75.0),
    ("Hyundai Ioniq 5", 77.4),
    ("Ford F-150 Lightning", 98.0),
    ("Rivian R1S", 105.0),
    ("BYD Seal", 82.5),
    ("Kia EV6 GT", 77.4),
    ("Tata Nexon EV Max", 40.5),
    ("MG ZS EV", 50.3),
]


@dataclass
class EVBay:
    bay_id: int
    occupied: bool
    vehicle_model: str = "EMPTY BAY"
    battery_kwh: float = 75.0
    soc: float = 0.0
    target_soc: float = 80.0
    hours_remaining: float = 4.0
    priority_multiplier: float = 1.0
    allocated_kw: float = 0.0
    urgency_score: float = 0.0
    status: str = "EMPTY BAY"
    session_kwh: float = 0.0

    @property
    def energy_needed_kwh(self) -> float:
        if not self.occupied or self.soc >= self.target_soc:
            return 0.0
        return max(0.0, ((self.target_soc - self.soc) / 100.0) * self.battery_kwh)


class VoltGuardEngine:
    def __init__(self):
        self.forecaster = MicrogridForecaster()
        self.running: bool = True
        self.speed: int = 5
        self.smart_mode: bool = True
        self.transformer_limit_kw: float = 200.0
        self.sim_minutes: float = 11 * 60 + 30
        self.cloud_factor: float = 0.95
        self.cumulative_cost_saved: float = 142.80
        self.last_overload_logged: bool = False
        self.event_log: List[Dict] = []
        self.history_series: List[Dict] = []
        self.bays: List[EVBay] = self._init_bays()
        self._push_log("KERNEL", "VOLTGUARD Deterministic Dispatch Kernel & Ridge Forecaster initialized.")

    def _init_bays(self) -> List[EVBay]:
        configs = [
            (1, True, "Tesla Model Y LR", 75.0, 34.0, 85.0, 2.2, 1.8),
            (2, True, "Ford F-150 Lightning", 98.0, 22.0, 80.0, 3.0, 1.0),
            (3, True, "Hyundai Ioniq 5", 77.4, 48.0, 90.0, 4.5, 1.0),
            (4, True, "Rivian R1S", 105.0, 19.0, 80.0, 1.8, 1.0),
            (5, True, "BYD Seal", 82.5, 61.0, 85.0, 6.0, 1.0),
            (6, True, "Kia EV6 GT", 77.4, 41.0, 80.0, 5.2, 1.0),
            (7, True, "Tata Nexon EV Max", 40.5, 76.0, 80.0, 3.5, 1.0),
            (8, False, "EMPTY BAY", 75.0, 0.0, 80.0, 0.0, 1.0),
        ]
        return [EVBay(*cfg) for cfg in configs]

    @property
    def sim_hour(self) -> float:
        return (self.sim_minutes % 1440) / 60.0

    @property
    def formatted_clock(self) -> str:
        total_mins = int(self.sim_minutes) % 1440
        hh = total_mins // 60
        mm = total_mins % 60
        return f"{hh:02d}:{mm:02d}"

    def get_tou_tariff(self, hour: float) -> Dict:
        if 17.5 <= hour <= 22.0:
            return {"rate": 14.50, "tier": "PEAK", "is_peak": True}
        elif 9.0 <= hour < 17.5:
            return {"rate": 8.20, "tier": "STANDARD", "is_peak": False}
        else:
            return {"rate": 4.80, "tier": "OFF-PEAK", "is_peak": False}

    def _push_log(self, level: str, message: str):
        entry = {
            "id": f"{int(self.sim_minutes)}-{random.randint(1000,9999)}",
            "time": self.formatted_clock,
            "level": level,
            "message": message,
        }
        self.event_log.insert(0, entry)
        self.event_log = self.event_log[:45]

    def apply_scenario(self, scenario: str):
        if scenario == "EVENING_RUSH":
            self.sim_minutes = 18 * 60 + 0
            self.cloud_factor = 0.85
            for b in self.bays:
                if b.occupied and b.soc > 65:
                    b.soc = random.uniform(25.0, 45.0)
                    b.hours_remaining = random.uniform(1.5, 3.5)
            self._push_log("SCENARIO", "Loaded EVENING RUSH (18:00): Peak TOU tariff active & solar sunset.")
        elif scenario == "CLOUD_DROP":
            self.cloud_factor = 0.22
            self._push_log("AI_WARN", "CLOUD COVER DROP: Solar PV output plunged 78%. Re-balancing bays.")
        elif scenario == "SOLAR_NOON":
            self.sim_minutes = 12 * 60 + 15
            self.cloud_factor = 1.0
            self._push_log("SCENARIO", "Loaded SOLAR NOON PEAK (12:15): Maximum PV irradiance surplus.")
        elif scenario == "ADD_URGENT_EV":
            empty = next((b for b in self.bays if not b.occupied), None)
            if not empty:
                empty = min(self.bays, key=lambda x: x.urgency_score)
            model, cap = random.choice(EV_CATALOG)
            empty.occupied = True
            empty.vehicle_model = model
            empty.battery_kwh = cap
            empty.soc = 16.0
            empty.target_soc = 85.0
            empty.hours_remaining = 1.4
            empty.priority_multiplier = 1.8
            empty.session_kwh = 0.0
            self._push_log("DISPATCH", f"URGENT EV plugged into Bay #{empty.bay_id} ({model}, 16% SoC, 1.4h left).")

    def handle_bay_action(self, action: str, bay_id: int):
        bay = next((b for b in self.bays if b.bay_id == bay_id), None)
        if not bay:
            return
        if action == "BOOST_PRIORITY" and bay.occupied:
            bay.priority_multiplier = 1.8 if bay.priority_multiplier < 1.5 else 1.0
            state = "BOOSTED (1.8x)" if bay.priority_multiplier > 1.5 else "NORMAL (1.0x)"
            self._push_log("OPERATOR", f"Bay #{bay_id} ({bay.vehicle_model}) priority set to {state}.")
        elif action == "REDUCE_DEPARTURE" and bay.occupied:
            bay.hours_remaining = max(0.5, round(bay.hours_remaining - 1.0, 1))
            self._push_log("OPERATOR", f"Bay #{bay_id} departure deadline tightened to {bay.hours_remaining}h.")
        elif action == "TOGGLE_PLUG":
            if bay.occupied:
                if bay.session_kwh > 0.5:
                    log_session_db(bay.bay_id, bay.vehicle_model, bay.session_kwh, bay.soc)
                self._push_log("OPERATOR", f"Bay #{bay_id} ({bay.vehicle_model}) unplugged.")
                bay.occupied = False
                bay.vehicle_model = "EMPTY BAY"
                bay.allocated_kw = 0.0
                bay.urgency_score = 0.0
                bay.status = "EMPTY BAY"
            else:
                model, cap = random.choice(EV_CATALOG)
                bay.occupied = True
                bay.vehicle_model = model
                bay.battery_kwh = cap
                bay.soc = round(random.uniform(20.0, 45.0), 1)
                bay.target_soc = 85.0
                bay.hours_remaining = round(random.uniform(2.0, 5.5), 1)
                bay.priority_multiplier = 1.0
                bay.session_kwh = 0.0
                self._push_log("OPERATOR", f"Bay #{bay_id} plugged in: {model} ({bay.soc}% SoC).")

    def step(self) -> Dict:
        dt_sim_minutes = (self.speed * 0.5) if self.running else 0.0
        dt_hours = dt_sim_minutes / 60.0
        self.sim_minutes = (self.sim_minutes + dt_sim_minutes) % 1440

        if self.cloud_factor < 0.92 and self.running:
            self.cloud_factor = min(0.95, self.cloud_factor + 0.004 * self.speed)

        hour = self.sim_hour
        solar_kw, building_kw = self.forecaster.current_ground_truth(hour, self.cloud_factor)
        tariff = self.get_tou_tariff(hour)

        available_ev_kw = max(0.0, self.transformer_limit_kw - building_kw + solar_kw)

        active_bays: List[EVBay] = []
        for bay in self.bays:
            if not bay.occupied:
                bay.allocated_kw = 0.0
                bay.urgency_score = -1.0
                bay.status = "EMPTY BAY"
                continue
            if bay.soc >= bay.target_soc:
                bay.allocated_kw = 0.0
                bay.urgency_score = 0.0
                bay.status = "TARGET MET"
                continue
            if self.running:
                bay.hours_remaining = max(0.25, bay.hours_remaining - dt_hours)
            bay.urgency_score = round(
                (bay.energy_needed_kwh / max(0.25, bay.hours_remaining)) * bay.priority_multiplier, 2
            )
            active_bays.append(bay)

        active_bays.sort(key=lambda b: b.urgency_score, reverse=True)

        uncontrolled_demand_kw = len(active_bays) * 22.0
        remaining_budget = available_ev_kw

        if self.smart_mode:
            for bay in active_bays:
                is_low_urgency = bay.urgency_score < 9.5 and bay.priority_multiplier < 1.5
                if tariff["is_peak"] and is_low_urgency and solar_kw < 15.0:
                    bay.allocated_kw = 0.0
                    bay.status = "DEFERRED PEAK"
                    continue
                if remaining_budget <= 0.5:
                    bay.allocated_kw = 0.0
                    bay.status = "DEFERRED PEAK" if tariff["is_peak"] else "TRICKLE / ECO"
                    continue
                alloc = min(22.0, remaining_budget)
                bay.allocated_kw = round(alloc, 1)
                remaining_budget -= alloc
                bay.status = "FAST CHARGING" if alloc >= 14.0 else "TRICKLE / ECO"
        else:
            for bay in active_bays:
                bay.allocated_kw = 22.0
                bay.status = "FAST CHARGING"

        total_ev_kw = round(sum(b.allocated_kw for b in self.bays), 1)
        for bay in active_bays:
            if self.running and bay.allocated_kw > 0:
                added_kwh = bay.allocated_kw * dt_hours * 0.94
                bay.session_kwh += added_kwh
                bay.soc = min(bay.target_soc, bay.soc + (added_kwh / bay.battery_kwh) * 100.0)
                if bay.soc >= bay.target_soc:
                    bay.soc = bay.target_soc
                    bay.status = "TARGET MET"
                    self._push_log("COMPLETE", f"Bay #{bay.bay_id} ({bay.vehicle_model}) reached {bay.target_soc:.0f}% target SoC.")
                    log_session_db(bay.bay_id, bay.vehicle_model, bay.session_kwh, bay.soc)

        net_transformer_kw = round(max(0.0, building_kw + total_ev_kw - solar_kw), 1)
        transformer_pct = round((net_transformer_kw / self.transformer_limit_kw) * 100.0, 1)
        peak_shaved_kw = round(max(0.0, uncontrolled_demand_kw - total_ev_kw), 1) if self.smart_mode else 0.0

        if self.running and self.smart_mode:
            solar_used_kw = min(solar_kw, building_kw + total_ev_kw)
            saved_step = (solar_used_kw * tariff["rate"] + peak_shaved_kw * (tariff["rate"] * 0.35)) * dt_hours
            self.cumulative_cost_saved += saved_step

        is_overload = transformer_pct > 100.0
        if is_overload and not self.last_overload_logged:
            msg = f"TRANSFORMER OVERLOAD: {net_transformer_kw} kW ({transformer_pct}%) exceeds {self.transformer_limit_kw} kW limit!"
            self._push_log("OVERLOAD", msg)
            log_event_db(self.formatted_clock, "OVERLOAD", msg, transformer_pct, self.cumulative_cost_saved)
            self.last_overload_logged = True
        elif not is_overload:
            self.last_overload_logged = False

        if self.running or len(self.history_series) == 0:
            self.history_series.append({
                "time": self.formatted_clock,
                "total_demand_kw": net_transformer_kw,
                "transformer_limit_kw": self.transformer_limit_kw,
                "solar_kw": solar_kw,
                "ev_load_kw": total_ev_kw,
                "building_kw": building_kw,
            })
            self.history_series = self.history_series[-36:]

        sorted_bays = sorted(self.bays, key=lambda b: (b.occupied, b.urgency_score), reverse=True)
        forecast = self.forecaster.forecast_horizon(hour, self.cloud_factor)

        return {
            "clock": self.formatted_clock,
            "running": self.running,
            "speed": self.speed,
            "smart_mode": self.smart_mode,
            "cloud_factor": round(self.cloud_factor * 100),
            "weather_label": "CLEAR SKY" if self.cloud_factor > 0.75 else ("PARTLY CLOUDY" if self.cloud_factor > 0.45 else "HEAVY CLOUD"),
            "kpis": {
                "solar_kw": solar_kw,
                "building_kw": building_kw,
                "ev_fleet_kw": total_ev_kw,
                "peak_shaved_kw": peak_shaved_kw,
                "available_ev_budget_kw": round(available_ev_kw, 1),
                "net_transformer_kw": net_transformer_kw,
                "transformer_limit_kw": self.transformer_limit_kw,
                "transformer_pct": transformer_pct,
                "is_overload": is_overload,
                "tariff_rate": tariff["rate"],
                "tariff_tier": tariff["tier"],
                "cumulative_cost_saved": round(self.cumulative_cost_saved, 2),
                "grid_import_kw": round(max(0.0, building_kw + total_ev_kw - solar_kw), 1),
            },
            "bays": [
                {
                    "bay_id": b.bay_id,
                    "occupied": b.occupied,
                    "vehicle_model": b.vehicle_model,
                    "soc": round(b.soc, 1),
                    "target_soc": round(b.target_soc, 0),
                    "energy_needed_kwh": round(b.energy_needed_kwh, 1),
                    "hours_remaining": round(b.hours_remaining, 1),
                    "priority_multiplier": b.priority_multiplier,
                    "urgency_score": b.urgency_score if b.occupied else 0.0,
                    "allocated_kw": b.allocated_kw,
                    "status": b.status,
                }
                for b in sorted_bays
            ],
            "telemetry": self.history_series,
            "forecast": forecast,
            "logs": self.event_log[:20],
        }
