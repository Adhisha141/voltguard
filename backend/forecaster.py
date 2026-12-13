import math
import numpy as np
from sklearn.linear_model import Ridge
from sklearn.preprocessing import PolynomialFeatures
from sklearn.pipeline import make_pipeline


class MicrogridForecaster:
    def __init__(self):
        self.solar_model = make_pipeline(PolynomialFeatures(degree=3), Ridge(alpha=1.0))
        self.load_model = make_pipeline(PolynomialFeatures(degree=3), Ridge(alpha=1.0))
        self.is_trained = False
        self.train()

    def _time_features(self, hour_float: float, cloud_factor: float) -> np.ndarray:
        rad = 2.0 * math.pi * (hour_float / 24.0)
        return np.array([
            math.sin(rad),
            math.cos(rad),
            math.sin(2 * rad),
            math.cos(2 * rad),
            cloud_factor,
        ])

    def _true_solar(self, hour_float: float, cloud_factor: float) -> float:
        if hour_float < 6.0 or hour_float > 18.5:
            return 0.0
        peak = 12.25
        spread = 3.1
        base = 115.0 * math.exp(-((hour_float - peak) ** 2) / (2 * spread ** 2))
        return max(0.0, base * cloud_factor)

    def _true_building_load(self, hour_float: float) -> float:
        base = 58.0
        morning = 38.0 * math.exp(-((hour_float - 10.5) ** 2) / (2 * 2.5 ** 2))
        afternoon = 52.0 * math.exp(-((hour_float - 15.5) ** 2) / (2 * 3.0 ** 2))
        evening = 28.0 * math.exp(-((hour_float - 19.5) ** 2) / (2 * 2.0 ** 2))
        return base + morning + afternoon + evening

    def train(self):
        rng = np.random.default_rng(42)
        X, y_solar, y_load = [], [], []
        for _ in range(30):
            daily_cloud = rng.uniform(0.35, 1.0)
            for step in range(96):
                hour = step * 0.25
                cloud = np.clip(daily_cloud + rng.normal(0, 0.05), 0.15, 1.0)
                X.append(self._time_features(hour, cloud))
                y_solar.append(max(0.0, self._true_solar(hour, cloud) + rng.normal(0, 2.5)))
                y_load.append(max(30.0, self._true_building_load(hour) + rng.normal(0, 3.0)))

        self.solar_model.fit(np.array(X), np.array(y_solar))
        self.load_model.fit(np.array(X), np.array(y_load))
        self.is_trained = True

    def current_ground_truth(self, hour_float: float, cloud_factor: float):
        solar = self._true_solar(hour_float, cloud_factor)
        load = self._true_building_load(hour_float)
        return round(solar, 2), round(load, 2)

    def forecast_horizon(self, current_hour: float, cloud_factor: float, steps: int = 4, step_minutes: int = 15):
        predictions = []
        for i in range(1, steps + 1):
            future_hour = (current_hour + (i * step_minutes) / 60.0) % 24.0
            feat = self._time_features(future_hour, cloud_factor).reshape(1, -1)
            pred_solar = max(0.0, float(self.solar_model.predict(feat)[0]))
            pred_load = max(35.0, float(self.load_model.predict(feat)[0]))
            net_headroom_200 = 200.0 - pred_load + pred_solar
            predictions.append({
                "horizon_min": i * step_minutes,
                "time_label": f"{int(future_hour):02d}:{int((future_hour % 1)*60):02d}",
                "pred_solar_kw": round(pred_solar, 1),
                "pred_building_kw": round(pred_load, 1),
                "pred_net_available_kw": round(net_headroom_200, 1),
            })

        avg_future_solar = sum(p["pred_solar_kw"] for p in predictions) / len(predictions)
        if avg_future_solar > 75.0:
            advisory = "SOLAR SURPLUS DETECTED: Pre-charging flexible EVs at zero marginal grid cost."
        elif 17.0 <= current_hour <= 21.5:
            advisory = "PEAK TOU TARIFF WINDOW: Deferring low-urgency EVs until off-peak night window (22:00)."
        elif cloud_factor < 0.5:
            advisory = "CLOUD TRANSIENT ALERT: Throttling non-priority bays to preserve transformer headroom."
        else:
            advisory = "NOMINAL GRID OPERATION: Balancing fleet urgency scores against building HVAC ramp."

        return {
            "points": predictions,
            "advisory": advisory,
            "model_type": "Ridge Poly-3 (30-Day Telemetry)",
        }
