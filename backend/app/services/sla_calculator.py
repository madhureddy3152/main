import re
import logging
from datetime import datetime, timezone, timedelta
from typing import Optional, List, Tuple

logger = logging.getLogger(__name__)

DAYS_ORDER = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]


def parse_schedule_text(text: Optional[str]) -> Tuple[List[str], str, str, str]:
    """
    Parses human-readable schedule text such as:
    - 'Fri Custom Business Hours (09:00 - 18:00 IST (+5:30))'
    - 'Mon-Fri Custom Business Hours (09:00 - 18:00 IST (+5:30))'
    - 'Mon, Wed, Fri Custom Business Hours (10:00 - 19:00 EST (-5:00))'
    Returns (days, start_time, end_time, timezone_str).
    """
    if not text:
        return ["Mon", "Tue", "Wed", "Thu", "Fri"], "09:00", "18:00", "IST (+5:30)"

    clean_text = text.strip()

    # 1. Parse shift start & end times
    time_m = re.search(r"(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})", clean_text)
    start_time = time_m.group(1).zfill(5) if time_m else "09:00"
    end_time = time_m.group(2).zfill(5) if time_m else "18:00"

    # 2. Parse timezone string / offset
    tz_str = "IST (+5:30)"
    tz_m = re.search(r"([A-Z]{2,4}\s*\([+-]\d{1,2}:\d{2}\))", clean_text)
    if tz_m:
        tz_str = tz_m.group(1).strip()
    else:
        tz_offset_m = re.search(r"([+-]\d{1,2}:\d{2})", clean_text)
        if tz_offset_m:
            tz_str = tz_offset_m.group(1).strip()

    # 3. Parse working days
    prefix = clean_text.split("Custom Business Hours")[0].strip()
    prefix = prefix.split("Business Hours")[0].strip()

    if "Mon-Fri" in prefix:
        days = ["Mon", "Tue", "Wed", "Thu", "Fri"]
    elif "Mon-Sat" in prefix:
        days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
    elif "Mon-Sun" in prefix or "All 7 Days" in prefix:
        days = list(DAYS_ORDER)
    else:
        found = []
        for d in DAYS_ORDER:
            if re.search(r"\b" + d + r"\b", prefix, re.IGNORECASE):
                found.append(d)
        days = found if found else ["Mon", "Tue", "Wed", "Thu", "Fri"]

    return days, start_time, end_time, tz_str


def get_tz_offset(tz_str: Optional[str]) -> timezone:
    """Extracts a standard datetime.timezone object from a string containing an offset like '+5:30' or '-5:00'."""
    if not tz_str:
        return timezone(timedelta(hours=5, minutes=30))  # Default IST

    tz_m = re.search(r"([+-])(\d{1,2}):(\d{2})", tz_str)
    if tz_m:
        sign = 1 if tz_m.group(1) == "+" else -1
        h = int(tz_m.group(2))
        m = int(tz_m.group(3))
        return timezone(sign * timedelta(hours=h, minutes=m))

    return timezone(timedelta(hours=5, minutes=30))


def calculate_sla_due_date(
    start_utc: Optional[datetime],
    target_minutes: Optional[int],
    business_hours_mode: Optional[str] = "24x7",
    business_hours_text: Optional[str] = None,
    business_days: Optional[List[str]] = None,
    business_hours_start: Optional[str] = None,
    business_hours_end: Optional[str] = None,
    timezone_str: Optional[str] = None,
) -> Optional[datetime]:
    """
    Calculates the exact SLA due date (in UTC) for a given start timestamp and target duration in minutes.
    If coverage mode is '24x7', adds continuous calendar minutes.
    If coverage mode is '8x5' or custom business hours, projects forward strictly during active shift hours
    on configured operating working days, skipping non-working days and outside-shift periods.
    """
    if not start_utc or target_minutes is None or target_minutes <= 0:
        return None

    mode = (business_hours_mode or "").strip().lower()
    if mode in ("24x7", "continuous", "none", ""):
        return start_utc + timedelta(minutes=target_minutes)

    # 1. Resolve configuration parameters
    days = list(business_days) if (business_days and len(business_days) > 0) else None
    st_time = business_hours_start
    et_time = business_hours_end
    tz_string = timezone_str

    if business_hours_text:
        parsed_days, parsed_st, parsed_et, parsed_tz = parse_schedule_text(business_hours_text)
        if not days:
            days = parsed_days
        if not st_time:
            st_time = parsed_st
        if not et_time:
            et_time = parsed_et
        if not tz_string:
            tz_string = parsed_tz

    if not days:
        days = ["Mon", "Tue", "Wed", "Thu", "Fri"]
    if not st_time:
        st_time = "09:00"
    if not et_time:
        et_time = "18:00"

    tz_offset = get_tz_offset(tz_string)

    try:
        sh_parts = [int(x) for x in st_time.split(":")]
        sh_h, sh_m = sh_parts[0], sh_parts[1]
    except Exception:
        sh_h, sh_m = 9, 0

    try:
        eh_parts = [int(x) for x in et_time.split(":")]
        eh_h, eh_m = eh_parts[0], eh_parts[1]
    except Exception:
        eh_h, eh_m = 18, 0

    # Ensure shift end is after shift start; if not, fallback to standard 09:00 - 18:00
    if eh_h < sh_h or (eh_h == sh_h and eh_m <= sh_m):
        eh_h, eh_m = 18, 0

    # Map allowed weekdays (0=Mon, 6=Sun)
    allowed_weekdays = set()
    for d in days:
        d_clean = str(d).strip()[:3].capitalize()
        if d_clean in DAYS_ORDER:
            allowed_weekdays.add(DAYS_ORDER.index(d_clean))

    if not allowed_weekdays:
        allowed_weekdays = {0, 1, 2, 3, 4}  # fallback Mon-Fri

    # 2. Convert start_utc to target local timezone
    if start_utc.tzinfo is None:
        dt_local = start_utc.replace(tzinfo=timezone.utc).astimezone(tz_offset)
    else:
        dt_local = start_utc.astimezone(tz_offset)

    remaining_minutes = float(target_minutes)

    # Guard loop against infinite iterations
    max_days = 365
    iterations = 0

    while remaining_minutes > 0 and iterations < max_days:
        iterations += 1
        current_w = dt_local.weekday()

        # If today is not an operating business day, advance to tomorrow at shift start
        if current_w not in allowed_weekdays:
            dt_local = (dt_local + timedelta(days=1)).replace(hour=sh_h, minute=sh_m, second=0, microsecond=0)
            continue

        shift_start_dt = dt_local.replace(hour=sh_h, minute=sh_m, second=0, microsecond=0)
        shift_end_dt = dt_local.replace(hour=eh_h, minute=eh_m, second=0, microsecond=0)

        # If current time is before shift start, advance to shift start
        if dt_local < shift_start_dt:
            dt_local = shift_start_dt

        # If current time is at or after shift end, advance to tomorrow at shift start
        if dt_local >= shift_end_dt:
            dt_local = (dt_local + timedelta(days=1)).replace(hour=sh_h, minute=sh_m, second=0, microsecond=0)
            continue

        # Active shift window today
        avail_mins = (shift_end_dt - dt_local).total_seconds() / 60.0
        if remaining_minutes <= avail_mins:
            dt_local = dt_local + timedelta(minutes=remaining_minutes)
            remaining_minutes = 0
            break
        else:
            remaining_minutes -= avail_mins
            dt_local = (dt_local + timedelta(days=1)).replace(hour=sh_h, minute=sh_m, second=0, microsecond=0)

    # 3. Convert back to naive UTC datetime
    due_utc = dt_local.astimezone(timezone.utc).replace(tzinfo=None)
    return due_utc


def calculate_business_minutes_elapsed(
    start_utc: Optional[datetime],
    end_utc: Optional[datetime],
    business_hours_mode: Optional[str] = "24x7",
    business_hours_text: Optional[str] = None,
    business_days: Optional[List[str]] = None,
    business_hours_start: Optional[str] = None,
    business_hours_end: Optional[str] = None,
    timezone_str: Optional[str] = None,
    paused_seconds: int = 0,
) -> int:
    """
    Calculates the exact number of working minutes elapsed between start_utc and end_utc
    strictly within active business operating hours and working days, subtracting paused seconds.
    If business_hours_mode is '24x7', 'continuous', or 'none', all elapsed calendar minutes count.
    """
    if not start_utc or not end_utc:
        return 0

    s_utc = start_utc.astimezone(timezone.utc).replace(tzinfo=None) if getattr(start_utc, "tzinfo", None) is not None else start_utc
    e_utc = end_utc.astimezone(timezone.utc).replace(tzinfo=None) if getattr(end_utc, "tzinfo", None) is not None else end_utc

    if e_utc <= s_utc:
        return 0

    mode = (business_hours_mode or "").strip().lower()
    if mode in ("24x7", "continuous", "none", ""):
        total_sec = max(0, int((e_utc - s_utc).total_seconds()) - (paused_seconds or 0))
        return max(1, total_sec // 60) if total_sec >= 60 else (1 if total_sec > 0 else 0)

    # 1. Resolve configuration parameters
    days = list(business_days) if (business_days and len(business_days) > 0) else None
    st_time = business_hours_start
    et_time = business_hours_end
    tz_string = timezone_str

    if business_hours_text:
        parsed_days, parsed_st, parsed_et, parsed_tz = parse_schedule_text(business_hours_text)
        if not days:
            days = parsed_days
        if not st_time:
            st_time = parsed_st
        if not et_time:
            et_time = parsed_et
        if not tz_string:
            tz_string = parsed_tz

    if not days:
        days = ["Mon", "Tue", "Wed", "Thu", "Fri"]
    if not st_time:
        st_time = "09:00"
    if not et_time:
        et_time = "18:00"

    tz_offset = get_tz_offset(tz_string)

    try:
        sh_parts = [int(x) for x in st_time.split(":")]
        sh_h, sh_m = sh_parts[0], sh_parts[1]
    except Exception:
        sh_h, sh_m = 9, 0

    try:
        eh_parts = [int(x) for x in et_time.split(":")]
        eh_h, eh_m = eh_parts[0], eh_parts[1]
    except Exception:
        eh_h, eh_m = 18, 0

    if eh_h < sh_h or (eh_h == sh_h and eh_m <= sh_m):
        eh_h, eh_m = 18, 0

    allowed_weekdays = set()
    for d in days:
        d_clean = str(d).strip()[:3].capitalize()
        if d_clean in DAYS_ORDER:
            allowed_weekdays.add(DAYS_ORDER.index(d_clean))

    if not allowed_weekdays:
        allowed_weekdays = {0, 1, 2, 3, 4}

    # 2. Convert start_utc and end_utc to target local timezone
    if start_utc.tzinfo is None:
        dt_start_local = start_utc.replace(tzinfo=timezone.utc).astimezone(tz_offset)
    else:
        dt_start_local = start_utc.astimezone(tz_offset)

    if end_utc.tzinfo is None:
        dt_end_local = end_utc.replace(tzinfo=timezone.utc).astimezone(tz_offset)
    else:
        dt_end_local = end_utc.astimezone(tz_offset)

    if dt_end_local <= dt_start_local:
        return 0

    # 3. Sum up active shift overlap for each day from start date to end date
    business_seconds = 0.0
    curr_date = dt_start_local.date()
    end_date = dt_end_local.date()

    max_days = 730
    count = 0

    while curr_date <= end_date and count < max_days:
        count += 1
        if curr_date.weekday() in allowed_weekdays:
            day_shift_start = datetime(
                curr_date.year, curr_date.month, curr_date.day,
                sh_h, sh_m, 0, tzinfo=tz_offset
            )
            day_shift_end = datetime(
                curr_date.year, curr_date.month, curr_date.day,
                eh_h, eh_m, 0, tzinfo=tz_offset
            )
            overlap_start = max(dt_start_local, day_shift_start)
            overlap_end = min(dt_end_local, day_shift_end)
            if overlap_end > overlap_start:
                business_seconds += (overlap_end - overlap_start).total_seconds()

        curr_date += timedelta(days=1)

    effective_sec = max(0.0, business_seconds - (paused_seconds or 0))
    if effective_sec >= 60.0:
        return int(effective_sec // 60.0)
    elif effective_sec > 0.0:
        return 1
    else:
        return 0
