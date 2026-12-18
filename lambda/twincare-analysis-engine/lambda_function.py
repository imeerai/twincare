import os
import re
import json
import math
import decimal
from datetime import datetime, timedelta, date
import boto3
from boto3.dynamodb.conditions import Key
dynamodb = boto3.resource('dynamodb')
ssm = boto3.client('ssm')
lambda_client = boto3.client('lambda')
REFERENCE_TABLE = os.environ.get('REFERENCE_TABLE', 'reference-dataset')
READINGS_TABLE = os.environ.get('READINGS_TABLE', 'plant-readings')
RESULTS_TABLE = os.environ.get('RESULTS_TABLE', 'analysis-results')
TREND_LAMBDA_NAME = os.environ.get('TREND_LAMBDA_NAME', 'twincare-trend-analyzer')
SAMPLE_INTERVAL_MIN = 5.0
VALID_RANGE = {'temperature': (-20.0, 60.0), 'humidity': (0.0, 100.0), 'soil_moisture': (1.0, 100.0)}
reference_table = dynamodb.Table(REFERENCE_TABLE)
results_table = dynamodb.Table(RESULTS_TABLE)
readings_table = dynamodb.Table(READINGS_TABLE)
STAGE_START_DAY = [('Germination', 0), ('Seedling', 7), ('Vegetative', 28), ('Flowering', 35), ('Fruiting', 49), ('Ripening', 56)]

def determine_growth_stage(manual_override, planting_date_str, today):
    if manual_override:
        return (manual_override.strip(), None)
    if not planting_date_str:
        return ('Vegetative', 'No planting date or manual stage override set in SSM - defaulting to Vegetative. Set /twincare/planting-date or /twincare/manual-growth-stage-override for accurate staging.')
    try:
        planting_date = datetime.strptime(planting_date_str, '%Y-%m-%d').date()
    except ValueError:
        return ('Vegetative', f"Invalid planting-date '{planting_date_str}' - defaulting to Vegetative.")
    days = (today - planting_date).days
    if days < 0:
        return ('Germination', None)
    stage = 'Germination'
    for name, start_day in STAGE_START_DAY:
        if days >= start_day:
            stage = name
    return (stage, None)
STAGE_START_RANGE = {'Germination': (0, 0), 'Seedling': (7, 14), 'Vegetative': (28, 56), 'Flowering': (35, 49), 'Fruiting': (49, 63), 'Ripening': (56, 70)}

def development_pace(calendar_days, growth_days, observed_stage):
    if calendar_days is None:
        return None
    if observed_stage in STAGE_START_RANGE:
        lo, hi = STAGE_START_RANGE[observed_stage]
        if calendar_days > hi:
            return {'status': 'slow', 'days': calendar_days - hi, 'basis': 'observed_stage', 'expected_start': [lo, hi]}
        if calendar_days < lo:
            return {'status': 'fast', 'days': lo - calendar_days, 'basis': 'observed_stage', 'expected_start': [lo, hi]}
        return {'status': 'normal', 'days': 0, 'basis': 'observed_stage', 'expected_start': [lo, hi]}
    delay = calendar_days - (growth_days or 0)
    return {'status': 'slow' if delay >= 2 else 'normal', 'days': round(max(0.0, delay), 1), 'basis': 'growth_days'}
HEALTHY_SCORE = 80.0
MIN_GROWTH_RATE = 0.25
RIPENING_START = dict(STAGE_START_DAY)['Ripening']

def stage_for_days(days):
    stage = 'Germination'
    for name, start_day in STAGE_START_DAY:
        if days >= start_day:
            stage = name
    return stage
STRESS_RISE_H = 6.0
STRESS_RECOVER_H = 24.0
MIN_LIGHT_COVERAGE_H = 20.0
MIN_HEALTH_HISTORY_MIN = 60.0
MAX_STEP_MIN = 30.0

def next_stress(prev, timestamp_ms, penalty):
    if not prev or prev.get('timestamp') is None or prev.get('stress') is None:
        return (float(penalty), 0.0)
    step_min = max(0.0, (int(timestamp_ms) - int(prev['timestamp'])) / 60000.0)
    if step_min > MAX_STEP_MIN:
        return (float(penalty), 0.0)
    prev_stress = float(prev['stress'])
    prev_history = float(prev.get('health_history_min', 0) or 0)
    history_min = prev_history + step_min
    if prev_history < MIN_HEALTH_HISTORY_MIN:
        stress = (prev_stress * prev_history + penalty * step_min) / history_min if history_min > 0 else float(penalty)
    else:
        tau_h = STRESS_RISE_H if penalty > prev_stress else STRESS_RECOVER_H
        stress = prev_stress + (penalty - prev_stress) * (1 - math.exp(-step_min / 60.0 / tau_h))
    return (max(0.0, min(100.0, stress)), history_min)

def growth_rate_for(health_score):
    return max(MIN_GROWTH_RATE, min(1.0, float(health_score) / HEALTHY_SCORE))

def next_growth_days(prev, timestamp_ms, start_days):
    if prev and prev.get('growth_days') is not None and (prev.get('timestamp') is not None):
        elapsed_days = max(0.0, (int(timestamp_ms) - int(prev['timestamp'])) / 86400000.0)
        rate = float(prev.get('growth_rate', 1))
        return float(prev['growth_days']) + elapsed_days * rate
    return float(start_days or 0)

def parse_range(text):
    if not text:
        return None
    t = re.sub('\\(.*?\\)', '', text.strip()).strip()
    t_clean = t.replace('C', '').replace('%', '').replace('h BRIGHT', '').replace('h', '').strip()
    m = re.match('^>\\s*([\\d.]+)$', t_clean)
    if m:
        return (float(m.group(1)), float('inf'))
    m = re.match('^<\\s*([\\d.]+)$', t_clean)
    if m:
        return (float('-inf'), float(m.group(1)))
    m = re.match('^([\\d.]+)\\s*-\\s*([\\d.]+)$', t_clean)
    if m:
        return (float(m.group(1)), float(m.group(2)))
    return None

def classify_against_bands(value, optimal_row, above_row, below_row, field_key):
    if value is None:
        return ('unknown', None)
    opt_range = parse_range(optimal_row.get(field_key))
    if opt_range is None:
        return ('not_applicable', None)
    low, high = opt_range
    if low <= value <= high:
        return ('optimal', optimal_row)
    if value > high:
        return ('above', above_row)
    return ('below', below_row)

LOW_HUMIDITY_COVERED_PENALTY = 5


def soil_covers_low_humidity(statuses):
    return statuses.get('humidity') == 'below' and statuses.get('soil_moisture') in ('optimal', 'above')


def compute_health_score(statuses, trend_declining):
    score = 100
    weights = {'temperature': 20, 'humidity': 15, 'soil_moisture': 25, 'light': 15}
    covered = soil_covers_low_humidity(statuses)
    for field, status in statuses.items():
        if status in ('above', 'below'):
            score -= LOW_HUMIDITY_COVERED_PENALTY if field == 'humidity' and covered else weights.get(field, 10)
    if trend_declining:
        score -= 10
    return max(0, min(100, score))

def get_ssm_param(name, default=None):
    try:
        resp = ssm.get_parameter(Name=name)
        val = resp['Parameter']['Value']
        return val if val else default
    except ssm.exceptions.ParameterNotFound:
        return default

def to_num(x):
    if x is None:
        return None
    if isinstance(x, decimal.Decimal):
        return float(x)
    try:
        return float(x)
    except (TypeError, ValueError):
        return None

def first_reading_date(device_id):
    try:
        resp = readings_table.query(KeyConditionExpression=Key('device_id').eq(device_id), ScanIndexForward=True, Limit=1)
        items = resp.get('Items', [])
        if not items:
            return None
        return datetime.utcfromtimestamp(int(items[0]['timestamp']) / 1000).strftime('%Y-%m-%d')
    except Exception as e:
        print(json.dumps({'first_reading_date_error': str(e)}))
        return None

def previous_result(device_id, timestamp_ms):
    try:
        resp = results_table.query(KeyConditionExpression=Key('device_id').eq(device_id) & Key('timestamp').lt(int(timestamp_ms)), ScanIndexForward=False, Limit=1)
        items = resp.get('Items', [])
        return items[0] if items else None
    except Exception as e:
        print(json.dumps({'previous_result_error': str(e)}))
        return None

def query_reference_bands(stage):
    resp = reference_table.query(KeyConditionExpression=Key('growth_stage').eq(stage))
    rows = {item['band']: item for item in resp.get('Items', [])}
    return (rows.get('Optimal', {}), rows.get('Above', {}), rows.get('Below', {}))

def invoke_trend_analyzer(device_id, timestamp_ms):
    try:
        resp = lambda_client.invoke(FunctionName=TREND_LAMBDA_NAME, InvocationType='RequestResponse', Payload=json.dumps({'device_id': device_id, 'timestamp': timestamp_ms}).encode('utf-8'))
        payload = json.loads(resp['Payload'].read())
        if 'trend' in payload:
            return payload['trend']
        return {'slope_per_hour': None, 'declining': False, 'reason': payload.get('error', 'trend-analyzer returned no trend')}
    except Exception as e:
        return {'slope_per_hour': None, 'declining': False, 'reason': f'trend-analyzer invoke failed: {e}'}

def bright_hours_24h(device_id, timestamp_ms):
    try:
        start = int(timestamp_ms) - 24 * 3600000
        resp = readings_table.query(KeyConditionExpression=Key('device_id').eq(device_id) & Key('timestamp').between(start, int(timestamp_ms)), ProjectionExpression='light_status')
        items = resp.get('Items', [])
        while resp.get('LastEvaluatedKey'):
            resp = readings_table.query(KeyConditionExpression=Key('device_id').eq(device_id) & Key('timestamp').between(start, int(timestamp_ms)), ProjectionExpression='light_status', ExclusiveStartKey=resp['LastEvaluatedKey'])
            items += resp.get('Items', [])
        n_bright = sum((1 for i in items if to_num(i.get('light_status')) == 1))
        covered_h = len(items) * SAMPLE_INTERVAL_MIN / 60.0
        bright_h = 24.0 * n_bright / len(items) if items else 0.0
        return (round(bright_h, 2), round(covered_h, 2))
    except Exception as e:
        print(json.dumps({'bright_hours_error': str(e)}))
        return (0.0, 0.0)

def valid(field, value):
    lo, hi = VALID_RANGE[field]
    return value if value is not None and lo <= value <= hi else None

def analyze_one_reading(reading, today=None):
    today = today or datetime.utcfromtimestamp(int(reading['timestamp']) / 1000).date()
    manual_override = get_ssm_param('/twincare/manual-growth-stage-override')
    planting_date_str = get_ssm_param('/twincare/planting-date')
    planting_date_source = 'ssm' if planting_date_str else None
    if not manual_override and (not planting_date_str):
        planting_date_str = first_reading_date(reading['device_id'])
        planting_date_source = 'first_reading' if planting_date_str else None
    stage, stage_warning = determine_growth_stage(manual_override, planting_date_str, today)
    calendar_days = None
    growth_days = None
    prev_any = previous_result(reading['device_id'], reading['timestamp'])
    if planting_date_str and (not stage_warning):
        calendar_days = (today - datetime.strptime(planting_date_str, '%Y-%m-%d').date()).days
        prev = prev_any
        if prev is not None and prev.get('planting_date') != planting_date_str:
            prev = None
        override = manual_override.strip() if manual_override else None
        if override in STAGE_START_RANGE and (prev is None or prev.get('stage_override') != override):
            growth_days = float(dict(STAGE_START_DAY)[override])
        else:
            growth_days = next_growth_days(prev, reading['timestamp'], max(0, calendar_days))
        if not manual_override:
            stage = stage_for_days(growth_days)
    optimal_row, above_row, below_row = query_reference_bands(stage)
    temp = valid('temperature', to_num(reading.get('temperature')))
    humidity = valid('humidity', to_num(reading.get('humidity')))
    soil = valid('soil_moisture', to_num(reading.get('soil_moisture')))
    temp_status, temp_row = classify_against_bands(temp, optimal_row, above_row, below_row, 'temp_values_C')
    hum_status, hum_row = classify_against_bands(humidity, optimal_row, above_row, below_row, 'humidity_values_pct')
    soil_status, soil_row = classify_against_bands(soil, optimal_row, above_row, below_row, 'soil_moisture_values_pct')
    trend = invoke_trend_analyzer(reading['device_id'], reading['timestamp'])
    bright_hours, light_coverage_h = bright_hours_24h(reading['device_id'], reading['timestamp'])
    light_status, light_row = classify_against_bands(bright_hours if light_coverage_h >= MIN_LIGHT_COVERAGE_H else None, optimal_row, above_row, below_row, 'light_bright_hours_per_24h')
    recommendations = []
    stress_predictions = []
    for field, status, row, action_key, stress_key in [('temperature', temp_status, temp_row, 'temp_action', 'temp_stress_type'), ('humidity', hum_status, hum_row, 'humidity_action', 'humidity_stress_type'), ('soil_moisture', soil_status, soil_row, 'soil_moisture_action', 'soil_moisture_stress_type'), ('light', light_status, light_row, 'light_action', 'light_stress_type')]:
        if field == 'humidity' and status == 'below' and soil_status in ('optimal', 'above'):
            recommendations.append('[humidity] Low humidity, but the soil moisture is covering it - keep watering on time.')
            continue
        if status in ('above', 'below') and row:
            action = row.get(action_key)
            stress_type = row.get(stress_key)
            if action:
                recommendations.append(f'[{field}] {action}')
            if stress_type and stress_type not in ('None', '-', ''):
                stress_predictions.append({'field': field, 'status': status, 'stress_type': stress_type})
    if trend.get('declining'):
        recommendations.append(f"[soil_moisture] Trend alert: moisture has dropped {trend.get('total_drop')}% over the last {trend.get('span_hours')}h even though current reading may still look fine - water soon.")
    statuses = {'temperature': temp_status, 'humidity': hum_status, 'soil_moisture': soil_status, 'light': light_status}
    instant_score = compute_health_score(statuses, bool(trend.get('declining')))
    stress, history_min = next_stress(prev_any, reading['timestamp'], 100 - instant_score)
    health_score = round(100 - stress, 1)
    growth_rate = growth_rate_for(health_score)
    pace = development_pace(calendar_days, growth_days, manual_override.strip() if manual_override else None)
    harvest = None
    if growth_days is not None:
        harvest = {'days_since_planting': calendar_days, 'growth_days': round(growth_days, 2), 'delay_days': pace['days'] if pace and pace['status'] == 'slow' else 0, 'days_to_ripening': round(max(0.0, RIPENING_START - growth_days) / growth_rate, 1)}
    return {'growth_stage': stage, 'stage_warning': stage_warning, 'statuses': statuses, 'recommendations': recommendations, 'stress_predictions': stress_predictions, 'trend': trend, 'light_bright_hours_24h': decimal.Decimal(str(bright_hours)), 'light_coverage_h': decimal.Decimal(str(light_coverage_h)), 'health_score': decimal.Decimal(str(health_score)), 'health_score_instant': instant_score, 'stress': decimal.Decimal(str(round(stress, 3))), 'health_history_min': decimal.Decimal(str(round(history_min, 2))), 'health_ready': history_min >= MIN_HEALTH_HISTORY_MIN, 'light_ready': light_coverage_h >= MIN_LIGHT_COVERAGE_H, 'planting_date': planting_date_str, 'stage_override': manual_override.strip() if manual_override else None, 'planting_date_source': planting_date_source, 'growth_days': round(growth_days, 3) if growth_days is not None else None, 'development_pace': pace, 'growth_rate': round(growth_rate, 3), 'harvest_prediction': harvest, 'source_reading_no': reading.get('reading_no'), 'analyzed_at': datetime.utcnow().isoformat()}

def _clean_for_dynamo(obj):
    if isinstance(obj, dict):
        return {k: _clean_for_dynamo(v) for k, v in obj.items() if v is not None}
    if isinstance(obj, list):
        return [_clean_for_dynamo(v) for v in obj]
    if isinstance(obj, float):
        return decimal.Decimal(str(obj))
    return obj

def _jsonable(obj):
    if isinstance(obj, dict):
        return {k: _jsonable(v) for k, v in obj.items()}
    if isinstance(obj, list):
        return [_jsonable(v) for v in obj]
    if isinstance(obj, decimal.Decimal):
        return float(obj)
    return obj

def _stream_image_to_dict(image):
    out = {}
    for k, v in image.items():
        if 'S' in v:
            out[k] = v['S']
        elif 'N' in v:
            out[k] = decimal.Decimal(v['N'])
        elif 'BOOL' in v:
            out[k] = v['BOOL']
    return out

def _handle_stream(event):
    processed = 0
    skipped = 0
    errors = []
    for record in event.get('Records', []):
        if record.get('eventName') != 'INSERT':
            skipped += 1
            continue
        new_image = record.get('dynamodb', {}).get('NewImage')
        if not new_image:
            skipped += 1
            continue
        try:
            item = _stream_image_to_dict(new_image)
            reading = {'device_id': item['device_id'], 'timestamp': int(item['timestamp']), 'temperature': item.get('temperature'), 'humidity': item.get('humidity'), 'soil_moisture': item.get('soil_moisture'), 'light_status': item.get('light_status'), 'reading_no': item.get('reading_no')}
            result = analyze_one_reading(reading)
            result['device_id'] = reading['device_id']
            result['timestamp'] = reading['timestamp']
            results_table.put_item(Item=_clean_for_dynamo(result))
            processed += 1
        except Exception as e:
            errors.append(str(e))
    print(json.dumps({'processed': processed, 'skipped': skipped, 'errors': errors}))
    return {'processed': processed, 'skipped': skipped, 'errors': errors}

def _handle_direct(event):
    device_id = event.get('device_id')
    timestamp = event.get('timestamp')
    if not device_id or timestamp is None:
        return {'error': 'direct-test mode needs at least device_id and timestamp'}
    reading = {'device_id': device_id, 'timestamp': int(timestamp), 'temperature': event.get('temperature'), 'humidity': event.get('humidity'), 'soil_moisture': event.get('soil_moisture'), 'light_status': event.get('light_status'), 'reading_no': event.get('reading_no')}
    result = analyze_one_reading(reading)
    result['device_id'] = reading['device_id']
    result['timestamp'] = reading['timestamp']
    if not event.get('dry_run'):
        results_table.put_item(Item=_clean_for_dynamo(result))
        result['_written_to'] = RESULTS_TABLE
    else:
        result['_dry_run'] = True
    return _jsonable(result)

def lambda_handler(event, context):
    if 'Records' in event:
        return _handle_stream(event)
    return _handle_direct(event)
