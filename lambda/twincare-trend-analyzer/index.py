"""
TwinCare trend analyser - standalone Lambda (twincare-trend-analyzer).

Input  (from twincare-analysis-engine via lambda:Invoke, or a manual test):
    {"device_id": "TwinCare-ESP32", "timestamp": <ms epoch, optional>, "hours": <window, optional>}
    If timestamp is omitted, the device's newest stored reading is used.

Output:
    {"trend": {"slope_per_hour", "declining", "readings_used", "span_hours",
               "total_drop", "window_hours", "reason"}}

The soil-moisture trend is the least-squares slope b of the readings in a recent
window (default 7 h). Only valid readings are used (soil value 0 means the probe
was not reading, so values outside 0 < x <= 100 are left out), and only the
newest unbroken run of readings counts: a gap of more than 30 minutes starts a
new run, so an outage or a power cycle cannot distort the slope.
"""

import os
import json
import decimal

import boto3
from boto3.dynamodb.conditions import Key

dynamodb = boto3.resource("dynamodb")
READINGS_TABLE = os.environ.get("READINGS_TABLE", "plant-readings")
readings_table = dynamodb.Table(READINGS_TABLE)

WINDOW_HOURS = 7.0              # trend window
MAX_GAP_MS = 30 * 60_000        # a longer gap breaks the run
MIN_READINGS = 12               # one hour of readings; fewer give no trend
DECLINE_SLOPE = -1.0            # points per hour: drying at least this fast ...
DECLINE_DROP = 5.0              # ... and at least this many points lost over the run = "declining"


def to_num(x):
    if x is None:
        return None
    if isinstance(x, decimal.Decimal):
        return float(x)
    try:
        return float(x)
    except (TypeError, ValueError):
        return None


def query_window(device_id, now_ms, hours=WINDOW_HOURS):
    cutoff = now_ms - int(hours * 3_600_000)
    key_cond = Key("device_id").eq(device_id) & Key("timestamp").between(cutoff, now_ms)
    resp = readings_table.query(KeyConditionExpression=key_cond, ScanIndexForward=True)
    items = resp.get("Items", [])
    while resp.get("LastEvaluatedKey"):
        resp = readings_table.query(KeyConditionExpression=key_cond, ScanIndexForward=True,
                                    ExclusiveStartKey=resp["LastEvaluatedKey"])
        items += resp.get("Items", [])
    rows = [{"timestamp": int(i["timestamp"]), "soil_moisture": to_num(i.get("soil_moisture"))} for i in items]
    return clean_run(rows)


def clean_run(rows):
    """Valid soil values only, and only the newest unbroken run (gaps over 30 min break it)."""
    rows = [r for r in rows if r["soil_moisture"] is not None and 0 < r["soil_moisture"] <= 100]
    run = []
    for r in rows:
        if run and r["timestamp"] - run[-1]["timestamp"] > MAX_GAP_MS:
            run = []
        run.append(r)
    return run


def analyze_trend(run, window_hours=WINDOW_HOURS):
    if len(run) < MIN_READINGS:
        return {"slope_per_hour": None, "declining": False, "readings_used": len(run),
                "window_hours": window_hours,
                "reason": f"not enough valid readings in the newest unbroken run (need >= {MIN_READINGS})"}
    xs = [r["timestamp"] / 3_600_000.0 for r in run]
    ys = [r["soil_moisture"] for r in run]
    x0 = xs[0]
    xs = [x - x0 for x in xs]
    mx = sum(xs) / len(xs)
    my = sum(ys) / len(ys)
    sxx = sum((x - mx) ** 2 for x in xs)
    if sxx == 0:
        return {"slope_per_hour": None, "declining": False, "readings_used": len(run),
                "window_hours": window_hours, "reason": "readings share one timestamp"}
    slope = sum((x - mx) * (y - my) for x, y in zip(xs, ys)) / sxx
    span_hours = xs[-1] - xs[0]
    total_drop = ys[0] - ys[-1]
    declining = slope <= DECLINE_SLOPE and total_drop >= DECLINE_DROP
    return {
        "slope_per_hour": round(slope, 3),
        "declining": declining,
        "readings_used": len(run),
        "span_hours": round(span_hours, 2),
        "total_drop": round(total_drop, 1),
        "window_hours": window_hours,
        "reason": "ok",
    }


def latest_timestamp(device_id):
    resp = readings_table.query(KeyConditionExpression=Key("device_id").eq(device_id),
                                ScanIndexForward=False, Limit=1)
    items = resp.get("Items", [])
    return int(items[0]["timestamp"]) if items else None


def lambda_handler(event, context):
    device_id = (event or {}).get("device_id")
    if not device_id:
        return {"error": "device_id is required"}
    now_ms = event.get("timestamp")
    now_ms = int(now_ms) if now_ms is not None else latest_timestamp(device_id)
    if now_ms is None:
        return {"trend": {"slope_per_hour": None, "declining": False, "readings_used": 0,
                          "reason": "no readings stored for this device"}}
    hours = float(event.get("hours", WINDOW_HOURS))
    trend = analyze_trend(query_window(device_id, now_ms, hours), hours)
    print(json.dumps({"device_id": device_id, "timestamp": now_ms, "trend": trend}))
    return {"trend": trend}
