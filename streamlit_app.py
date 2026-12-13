import time
import streamlit as st
from engine import VoltGuardEngine
from models import init_db

st.set_page_config(page_title="VOLTGUARD — Smart Microgrid & EV Load Balancer", layout="wide")
init_db()

if "vg_engine" not in st.session_state:
    st.session_state.vg_engine = VoltGuardEngine()

eng = st.session_state.vg_engine

# Top controls
c1, c2, c3, c4, c5 = st.columns([1.4, 1, 1, 1.4, 1.5])
with c1:
    if st.button("Evening Rush (18:00)"):
        eng.apply_scenario("EVENING_RUSH")
with c2:
    if st.button("Cloud Drop"):
        eng.apply_scenario("CLOUD_DROP")
with c3:
    if st.button("Solar Noon"):
        eng.apply_scenario("SOLAR_NOON")
with c4:
    if st.button("+ Plug Urgent EV"):
        eng.apply_scenario("ADD_URGENT_EV")
with c5:
    smart = st.toggle("Smart AI Balancer", value=eng.smart_mode)
    eng.smart_mode = smart

eng.transformer_limit_kw = st.slider(
    "Transformer Hard Limit (kW)", min_value=120, max_value=360, value=int(eng.transformer_limit_kw), step=10
)

snap = eng.step()
kpis = snap["kpis"]

st.caption(f"Sim Clock: **{snap['clock']}** | Weather: **{snap['weather_label']} ({snap['cloud_factor']}%)** | Tariff: **₹{kpis['tariff_rate']:.2f}/kWh ({kpis['tariff_tier']})**")

m1, m2, m3, m4, m5 = st.columns(5)
m1.metric("Solar PV", f"{kpis['solar_kw']} kW")
m2.metric("Building Load", f"{kpis['building_kw']} kW")
m3.metric("EV Fleet", f"{kpis['ev_fleet_kw']} kW", delta=f"-{kpis['peak_shaved_kw']} kW shaved")
m4.metric("Transformer Load", f"{kpis['transformer_pct']}%", delta=f"{kpis['net_transformer_kw']}/{kpis['transformer_limit_kw']} kW")
m5.metric("Cost Saved", f"₹{kpis['cumulative_cost_saved']:.2f}")

st.info(snap["forecast"]["advisory"])

st.subheader("EV Charging Bays (Sorted by Urgency)")
st.dataframe(
    [
        {
            "Rank": i + 1,
            "Bay": b["bay_id"],
            "Vehicle": b["vehicle_model"],
            "SoC %": f"{b['soc']}% -> {b['target_soc']}%",
            "Left (h)": b["hours_remaining"],
            "Urgency": b["urgency_score"],
            "Allocated (kW)": b["allocated_kw"],
            "Status": b["status"],
        }
        for i, b in enumerate(snap["bays"])
    ],
    use_container_width=True,
    hide_index=True,
)

st.subheader("Recent Kernel & AI Logs")
for entry in snap["logs"][:8]:
    st.text(f"[{entry['time']}] [{entry['level']}] {entry['message']}")

live = st.checkbox("Auto-refresh every 1s", value=True)
if live:
    time.sleep(1.0)
    st.rerun()
