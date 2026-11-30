import io
import os
import sqlite3
import hashlib
import secrets
from pathlib import Path

import pandas as pd
from flask import Flask, jsonify, request, send_file
from flask_cors import CORS

BASE_DIR = Path(__file__).resolve().parent
DB_PATH = Path("/tmp/emergency.db") if os.environ.get("VERCEL") else BASE_DIR / "emergency.db"
DEFAULT_CSV = BASE_DIR / "data" / "emergency_calls.csv"

app = Flask(__name__) 
CORS(app)


def connect_db():
    connection = sqlite3.connect(DB_PATH)
    connection.row_factory = sqlite3.Row
    return connection


def init_db():
    with connect_db() as conn:
        conn.executescript("""
        CREATE TABLE IF NOT EXISTS incidents (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            call_id TEXT,
            call_time TEXT,
            dispatch_time TEXT,
            arrival_time TEXT,
            incident_type TEXT,
            location TEXT,
            unit_id TEXT,
            severity TEXT,
            latitude REAL,
            longitude REAL,
            dispatch_interval REAL,
            arrival_interval REAL,
            total_response_time REAL,
            validation_status TEXT,
            error_type TEXT,
            affected_column TEXT,
            error_description TEXT,
            exclusion_reason TEXT,
            original_row TEXT,
            data_source TEXT,
            import_date TEXT,
            import_batch_id TEXT,
            last_updated_date TEXT
        );
        CREATE TABLE IF NOT EXISTS admins (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            email TEXT UNIQUE NOT NULL,
            password_hash TEXT NOT NULL,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS admin_sessions (
            token TEXT PRIMARY KEY,
            admin_id INTEGER NOT NULL,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY(admin_id) REFERENCES admins(id)
        );
        CREATE TABLE IF NOT EXISTS validation_results (
            validation_id INTEGER PRIMARY KEY AUTOINCREMENT,
            call_id TEXT,
            validation_status TEXT,
            error_type TEXT,
            affected_column TEXT,
            error_description TEXT,
            exclusion_reason TEXT,
            original_call_time TEXT,
            original_dispatch_time TEXT,
            original_arrival_time TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_incidents_call_id ON incidents(call_id);
        CREATE INDEX IF NOT EXISTS idx_incidents_type ON incidents(incident_type);
        CREATE INDEX IF NOT EXISTS idx_incidents_location ON incidents(location);
        CREATE INDEX IF NOT EXISTS idx_incidents_call_time ON incidents(call_time);
        """)
        incident_columns = {row[1] for row in conn.execute("PRAGMA table_info(incidents)")}
        for column_name in ("import_date", "import_batch_id", "last_updated_date"):
            if column_name not in incident_columns:
                conn.execute(f"ALTER TABLE incidents ADD COLUMN {column_name} TEXT")


def clean_text(value):
    if pd.isna(value):
        return None
    text = str(value).strip()
    return text or None


def parse_datetime(value):
    if pd.isna(value) or str(value).strip() == "":
        return None
    parsed = pd.to_datetime(value, errors="coerce")
    return parsed if pd.notna(parsed) else None


def process_dataframe(dataframe):
    dataframe = dataframe.copy()
    column_aliases = {
        "Call_ID": "call_id", "Incident_ID": "call_id",
        "Call_Time": "call_time", "Call_DateTime": "call_time",
        "Dispatch_Time": "dispatch_time", "Dispatch_DateTime": "dispatch_time",
        "Arrival_Time": "arrival_time", "Arrival_DateTime": "arrival_time",
        "Incident_Type": "incident_type", "Incident_Category": "incident_type",
        "Location": "location", "Unit_ID": "unit_id", "Emergency_Unit_ID": "unit_id",
        "Severity": "severity", "Latitude": "latitude", "Longitude": "longitude",
    }
    normalized = dataframe.rename(columns=column_aliases)

    seen_ids = set()
    records = []
    validation_rows = []

    for _, row in normalized.iterrows():
        call_id = clean_text(row.get("call_id"))
        call_raw = clean_text(row.get("call_time"))
        dispatch_raw = clean_text(row.get("dispatch_time"))
        arrival_raw = clean_text(row.get("arrival_time"))

        call_time = parse_datetime(call_raw)
        dispatch_time = parse_datetime(dispatch_raw)
        arrival_time = parse_datetime(arrival_raw)

        problems = []

        if not call_id:
            problems.append(("Incomplete Record", "Call_ID", "Call ID is missing", "Excluded from response-time calculations"))
        elif call_id in seen_ids:
            problems.append(("Duplicate Record", "Call_ID", f"Duplicate Call ID: {call_id}", "Duplicate record retained for inspection"))
        else:
            seen_ids.add(call_id)

        if call_raw and call_time is None:
            problems.append(("Missing Timestamp", "Call_Time", "Call timestamp has an invalid format", "Excluded from response-time calculations"))
        elif not call_raw:
            problems.append(("Missing Timestamp", "Call_Time", "Call timestamp is missing", "Excluded from response-time calculations"))

        if dispatch_raw and dispatch_time is None:
            problems.append(("Missing Timestamp", "Dispatch_Time", "Dispatch timestamp has an invalid format", "Excluded from dispatch calculations"))
        elif not dispatch_raw:
            problems.append(("Missing Timestamp", "Dispatch_Time", "Dispatch timestamp is missing", "Excluded from dispatch calculations"))

        if arrival_raw and arrival_time is None:
            problems.append(("Missing Timestamp", "Arrival_Time", "Arrival timestamp has an invalid format", "Excluded from arrival calculations"))
        elif not arrival_raw:
            problems.append(("Missing Timestamp", "Arrival_Time", "Arrival timestamp is missing", "Excluded from arrival calculations"))

        if call_time is not None and dispatch_time is not None and dispatch_time < call_time:
            problems.append(("Invalid Sequence", "Dispatch_Time", "Dispatch occurs before call time", "Excluded from dispatch calculations"))
        if dispatch_time is not None and arrival_time is not None and arrival_time < dispatch_time:
            problems.append(("Invalid Sequence", "Arrival_Time", "Arrival occurs before dispatch time", "Excluded from arrival calculations"))

        dispatch_interval = None
        arrival_interval = None
        total_response_time = None

        if call_time is not None and dispatch_time is not None and dispatch_time >= call_time:
            dispatch_interval = (dispatch_time - call_time).total_seconds() / 60
        if dispatch_time is not None and arrival_time is not None and arrival_time >= dispatch_time:
            arrival_interval = (arrival_time - dispatch_time).total_seconds() / 60
        if call_time is not None and arrival_time is not None and arrival_time >= call_time:
            total_response_time = (arrival_time - call_time).total_seconds() / 60

        if problems:
            statuses = [problem[0] for problem in problems]
            if "Invalid Sequence" in statuses:
                status = "Invalid Sequence"
            elif "Duplicate Record" in statuses:
                status = "Duplicate Record"
            elif "Incomplete Record" in statuses:
                status = "Incomplete Record"
            else:
                status = "Missing Timestamp"
            error_type = "; ".join(dict.fromkeys(statuses))
            affected_column = "; ".join(dict.fromkeys(problem[1] for problem in problems))
            error_description = "; ".join(dict.fromkeys(problem[2] for problem in problems))
            exclusion_reason = "; ".join(dict.fromkeys(problem[3] for problem in problems))
        else:
            status = "Valid"
            error_type = None
            affected_column = None
            error_description = None
            exclusion_reason = None

        location_name = clean_text(row.get("location")) or "Unknown"
        latitude = float(row["latitude"]) if "latitude" in row and pd.notna(row["latitude"]) else None
        longitude = float(row["longitude"]) if "longitude" in row and pd.notna(row["longitude"]) else None
        if latitude is None or longitude is None:
            latitude, longitude = LOCATION_COORDINATES.get(location_name, (18.5204, 73.8567))

        records.append({
            "call_id": call_id,
            "call_time": call_time.isoformat(sep=" ") if call_time is not None else None,
            "dispatch_time": dispatch_time.isoformat(sep=" ") if dispatch_time is not None else None,
            "arrival_time": arrival_time.isoformat(sep=" ") if arrival_time is not None else None,
            "incident_type": clean_text(row.get("incident_type")) or "Other",
            "location": location_name,
            "unit_id": clean_text(row.get("unit_id")),
            "severity": clean_text(row.get("severity")) or "Unknown",
            "latitude": latitude,
            "longitude": longitude,
            "dispatch_interval": dispatch_interval,
            "arrival_interval": arrival_interval,
            "total_response_time": total_response_time,
            "validation_status": status,
            "error_type": error_type,
            "affected_column": affected_column,
            "error_description": error_description,
            "exclusion_reason": exclusion_reason,
            "original_row": row.to_json(),
            "data_source": clean_text(row.get("Data_Source")) or "CSV Import",
        })

        if problems:
            validation_rows.append({
                "call_id": call_id,
                "validation_status": status,
                "error_type": error_type,
                "affected_column": affected_column,
                "error_description": error_description,
                "exclusion_reason": exclusion_reason,
                "original_call_time": call_raw,
                "original_dispatch_time": dispatch_raw,
                "original_arrival_time": arrival_raw,
            })

    return records, validation_rows


def replace_records(dataframe):
    records, validation_rows = process_dataframe(dataframe)
    with connect_db() as conn:
        conn.execute("DELETE FROM incidents")
        conn.execute("DELETE FROM validation_results")
        conn.execute("DELETE FROM sqlite_sequence WHERE name='incidents'")
        conn.execute("DELETE FROM sqlite_sequence WHERE name='validation_results'")

        conn.executemany("""
            INSERT INTO incidents (
                call_id, call_time, dispatch_time, arrival_time, incident_type, location,
                unit_id, severity, latitude, longitude, dispatch_interval, arrival_interval,
                total_response_time, validation_status, error_type, affected_column,
                error_description, exclusion_reason, original_row, data_source
            ) VALUES (
                :call_id, :call_time, :dispatch_time, :arrival_time, :incident_type, :location,
                :unit_id, :severity, :latitude, :longitude, :dispatch_interval, :arrival_interval,
                :total_response_time, :validation_status, :error_type, :affected_column,
                :error_description, :exclusion_reason, :original_row, :data_source
            )
        """, records)

        conn.executemany("""
            INSERT INTO validation_results (
                call_id, validation_status, error_type, affected_column, error_description,
                exclusion_reason, original_call_time, original_dispatch_time, original_arrival_time
            ) VALUES (
                :call_id, :validation_status, :error_type, :affected_column, :error_description,
                :exclusion_reason, :original_call_time, :original_dispatch_time, :original_arrival_time
            )
        """, validation_rows)

    return len(records)


def date_filter_sql(alias="i", args=None):
    args = args or {}
    clauses = []
    values = []
    preset = args.get("preset", "")
    year = str(args.get("year", ""))
    month = str(args.get("month", "")).strip()
    if month:
        month = month.zfill(2)

    if preset == "today":
        from datetime import date
        today = date.today().isoformat()
        clauses.append(f"substr({alias}.call_time, 1, 10) = ?")
        values.append(today)
    elif preset == "previous_year":
        from datetime import datetime
        year = str(datetime.now().year - 1)
    elif preset == "current_year":
        from datetime import datetime
        year = str(datetime.now().year)
    elif preset == "last_5_years":
        from datetime import datetime
        current = datetime.now().year
        clauses.append(f"substr({alias}.call_time, 1, 4) BETWEEN ? AND ?")
        values.extend([str(current - 4), str(current)])

    if year:
        if preset == "current_year" or preset == "previous_year" or args.get("year"):
            clauses.append(f"substr({alias}.call_time, 1, 4) = ?")
            values.append(year)
    if month:
        clauses.append(f"substr({alias}.call_time, 6, 2) = ?")
        values.append(month)
    if args.get("start_date"):
        clauses.append(f"{alias}.call_time >= ?")
        values.append(args["start_date"])
    if args.get("end_date"):
        clauses.append(f"{alias}.call_time <= ?")
        values.append(args["end_date"] + " 23:59:59")
    if args.get("incident_type"):
        clauses.append(f"{alias}.incident_type = ?")
        values.append(args["incident_type"])
    if args.get("location"):
        clauses.append(f"{alias}.location = ?")
        values.append(args["location"])
    if args.get("severity"):
        clauses.append(f"{alias}.severity = ?")
        values.append(args["severity"])
    if args.get("validation_status"):
        if args["validation_status"] == "Excluded":
            clauses.append(f"{alias}.validation_status != 'Valid'")
        else:
            clauses.append(f"{alias}.validation_status = ?")
            values.append(args["validation_status"])
    return (" AND " + " AND ".join(clauses) if clauses else ""), values


def rows_to_dicts(rows):
    return [dict(row) for row in rows]


LOCATION_COORDINATES = {
    "Pune City": (18.5204, 73.8567), "Hadapsar": (18.5089, 73.9259),
    "Kothrud": (18.5074, 73.8077), "Hinjewadi": (18.5913, 73.7389),
    "Wakad": (18.5977, 73.7636), "Baner": (18.5590, 73.7797),
    "Viman Nagar": (18.5679, 73.9143), "Shivajinagar": (18.5304, 73.8526),
    "Kharadi": (18.5510, 73.9470), "Swargate": (18.5018, 73.8636),
    "Pimpri-Chinchwad": (18.6298, 73.7997), "Deccan": (18.5167, 73.8416),
}


def password_hash(password):
    return hashlib.sha256(password.encode("utf-8")).hexdigest()


@app.post("/api/auth/signup")
def signup():
    body = request.get_json(silent=True) or {}
    name = str(body.get("name", "")).strip()
    email = str(body.get("email", "")).strip().lower()
    password = str(body.get("password", ""))
    if len(name) < 2 or "@" not in email or len(password) < 6:
        return jsonify({"error": "Enter a name, valid email, and password of at least 6 characters"}), 400
    with connect_db() as conn:
        try:
            cursor = conn.execute("INSERT INTO admins (name, email, password_hash) VALUES (?, ?, ?)", (name, email, password_hash(password)))
            admin_id = cursor.lastrowid
        except sqlite3.IntegrityError:
            return jsonify({"error": "An account already exists for this email"}), 409
        token = secrets.token_urlsafe(32)
        conn.execute("INSERT INTO admin_sessions (token, admin_id) VALUES (?, ?)", (token, admin_id))
    return jsonify({"token": token, "admin": {"name": name, "email": email}})


@app.post("/api/auth/login")
def login():
    body = request.get_json(silent=True) or {}
    email = str(body.get("email", "")).strip().lower()
    password = str(body.get("password", ""))
    with connect_db() as conn:
        admin = conn.execute("SELECT * FROM admins WHERE email=?", (email,)).fetchone()
    if not admin or admin["password_hash"] != password_hash(password):
        return jsonify({"error": "Invalid email or password"}), 401
    token = secrets.token_urlsafe(32)
    with connect_db() as conn:
        conn.execute("INSERT INTO admin_sessions (token, admin_id) VALUES (?, ?)", (token, admin["id"]))
    return jsonify({"token": token, "admin": {"name": admin["name"], "email": admin["email"]}})


@app.post("/api/auth/logout")
def logout():
    token = request.headers.get("Authorization", "").removeprefix("Bearer ").strip()
    if token:
        with connect_db() as conn:
            conn.execute("DELETE FROM admin_sessions WHERE token=?", (token,))
    return jsonify({"ok": True})


@app.post("/api/incidents/create")
def create_incident():
    body = request.get_json(silent=True) or {}
    call_id = str(body.get("call_id", "")).strip()
    if not call_id:
        return jsonify({"error": "Incident ID is required"}), 400

    now = pd.Timestamp.now().strftime("%Y-%m-%d %H:%M:%S")
    call_time = str(body.get("call_time", "")).strip()
    dispatch_time = str(body.get("dispatch_time", "")).strip() or None
    arrival_time = str(body.get("arrival_time", "")).strip() or None

    if not call_time:
        return jsonify({"error": "Call received date and time is required"}), 400

    dataframe = pd.DataFrame([{
        "Incident_ID": call_id,
        "Call_DateTime": call_time,
        "Dispatch_DateTime": dispatch_time,
        "Arrival_DateTime": arrival_time,
        "Incident_Category": body.get("incident_type", "Other"),
        "Location": body.get("location", "Pune City"),
        "Severity": body.get("severity", "Medium"),
        "Emergency_Unit_ID": body.get("unit_id", ""),
        "Latitude": body.get("latitude") or None,
        "Longitude": body.get("longitude") or None,
        "Data_Source": "ADMIN ENTRY",
    }])

    with connect_db() as conn:
        existing = conn.execute("SELECT id FROM incidents WHERE call_id=?", (call_id,)).fetchone()
        if existing:
            return jsonify({"error": "This Incident ID already exists"}), 409

    records, _ = process_dataframe(dataframe)
    record = records[0]
    record["data_source"] = "ADMIN ENTRY"
    record["import_batch_id"] = now.replace(" ", "-").replace(":", "")

    with connect_db() as conn:
        conn.execute("""
            INSERT INTO incidents (
                call_id, call_time, dispatch_time, arrival_time, incident_type, location,
                unit_id, severity, latitude, longitude, dispatch_interval, arrival_interval,
                total_response_time, validation_status, error_type, affected_column,
                error_description, exclusion_reason, original_row, data_source,
                import_date, import_batch_id, last_updated_date
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """, (
            record["call_id"], record["call_time"], record["dispatch_time"], record["arrival_time"],
            record["incident_type"], record["location"], record["unit_id"], record["severity"],
            record["latitude"], record["longitude"], record["dispatch_interval"], record["arrival_interval"],
            record["total_response_time"], record["validation_status"], record["error_type"],
            record["affected_column"], record["error_description"], record["exclusion_reason"],
            record["original_row"], record["data_source"], now, record["import_batch_id"], now
        ))

    return jsonify({"message": "Today's incident was added successfully", "call_id": call_id}), 201


@app.get("/api/historical-database")
def historical_database():
    search = request.args.get("search", "").strip()
    page = max(int(request.args.get("page", 1)), 1)
    per_page = min(max(int(request.args.get("per_page", 50)), 1), 200)
    filter_sql, values = date_filter_sql("i", request.args)
    if search:
        filter_sql += " AND (i.call_id LIKE ? OR i.location LIKE ? OR i.incident_type LIKE ?)"
        values.extend([f"%{search}%"] * 3)

    with connect_db() as conn:
        total = conn.execute(f"SELECT COUNT(*) FROM incidents i WHERE 1=1 {filter_sql}", values).fetchone()[0]
        rows = conn.execute(f"""
            SELECT id, call_id, call_time, dispatch_time, arrival_time, incident_type, location,
                   severity, unit_id, latitude, longitude, validation_status, data_source,
                   COALESCE(import_date, '') import_date,
                   COALESCE(import_batch_id, '') import_batch_id,
                   COALESCE(last_updated_date, '') last_updated_date
            FROM incidents i WHERE 1=1 {filter_sql}
            ORDER BY call_time DESC LIMIT ? OFFSET ?
        """, values + [per_page, (page - 1) * per_page]).fetchall()
    return jsonify({"items": rows_to_dicts(rows), "total": total, "page": page, "per_page": per_page})


@app.get("/api/historical-comparison")
def historical_comparison():
    years = [str(value) for value in request.args.get("years", "").split(",") if value.strip()]
    if not years:
        return jsonify({"years": []})

    results = []
    with connect_db() as conn:
        for year in years:
            row = dict(conn.execute("""
                SELECT COUNT(*) total,
                       AVG(dispatch_interval) avg_dispatch,
                       AVG(arrival_interval) avg_arrival,
                       AVG(total_response_time) avg_total,
                       SUM(CASE WHEN validation_status='Valid' THEN 1 ELSE 0 END) valid,
                       SUM(CASE WHEN validation_status!='Valid' THEN 1 ELSE 0 END) invalid
                FROM incidents WHERE substr(call_time,1,4)=?
            """, (year,)).fetchone())

            categories = conn.execute("SELECT incident_type name, COUNT(*) count FROM incidents WHERE substr(call_time,1,4)=? GROUP BY incident_type", (year,)).fetchall()
            severity = conn.execute("SELECT severity name, COUNT(*) count FROM incidents WHERE substr(call_time,1,4)=? GROUP BY severity", (year,)).fetchall()
            locations = conn.execute("SELECT location name, COUNT(*) count FROM incidents WHERE substr(call_time,1,4)=? GROUP BY location ORDER BY count DESC LIMIT 10", (year,)).fetchall()
            monthly = conn.execute("SELECT substr(call_time,6,2) month, COUNT(*) count FROM incidents WHERE substr(call_time,1,4)=? GROUP BY month ORDER BY month", (year,)).fetchall()

            results.append({"year": year, "summary": row, "categories": rows_to_dicts(categories), "severity": rows_to_dicts(severity), "locations": rows_to_dicts(locations), "monthly": rows_to_dicts(monthly)})

    return jsonify({"years": results})


@app.get("/api/metadata")
def metadata():
    with connect_db() as conn:
        years = conn.execute("SELECT substr(call_time, 1, 4) year, COUNT(*) count FROM incidents WHERE call_time IS NOT NULL GROUP BY year ORDER BY year DESC").fetchall()
        locations = conn.execute("SELECT location, COUNT(*) count FROM incidents GROUP BY location ORDER BY count DESC").fetchall()
    return jsonify({"years": rows_to_dicts(years), "locations": rows_to_dicts(locations)})


@app.get("/api/health")
def health():
    return jsonify({"status": "ok", "database": str(DB_PATH)})


@app.get("/api/dashboard")
def dashboard():
    with connect_db() as conn:
        filter_sql, values = date_filter_sql("i", request.args)
        kpis = dict(conn.execute(f"""
            SELECT COUNT(*) AS total_calls,
                   COUNT(DISTINCT CASE WHEN unit_id IS NOT NULL THEN unit_id END) AS units,
                   AVG(CASE WHEN dispatch_interval IS NOT NULL THEN dispatch_interval END) AS avg_dispatch,
                   AVG(CASE WHEN arrival_interval IS NOT NULL THEN arrival_interval END) AS avg_arrival,
                   SUM(CASE WHEN validation_status='Valid' THEN 1 ELSE 0 END) AS valid_records,
                   SUM(CASE WHEN validation_status!='Valid' THEN 1 ELSE 0 END) AS excluded_records
            FROM incidents i WHERE 1=1 {filter_sql}
        """, values).fetchone())

        category_rows = conn.execute(f"""
            SELECT incident_type AS name, COUNT(*) AS count
            FROM incidents i WHERE 1=1 {filter_sql}
            GROUP BY incident_type ORDER BY count DESC
        """, values).fetchall()

        response_rows = conn.execute(f"""
            SELECT incident_type AS name, AVG(total_response_time) AS value
            FROM incidents i WHERE 1=1 {filter_sql} AND total_response_time IS NOT NULL
            GROUP BY incident_type ORDER BY value DESC
        """, values).fetchall()

        location_rows = conn.execute(f"""
            SELECT location AS name, COUNT(*) AS count
            FROM incidents i WHERE 1=1 {filter_sql}
            GROUP BY location ORDER BY count DESC LIMIT 10
        """, values).fetchall()

        trend_rows = conn.execute(f"""
            SELECT substr(call_time, 1, 10) AS date, COUNT(*) AS count
            FROM incidents i WHERE 1=1 {filter_sql} AND call_time IS NOT NULL
            GROUP BY substr(call_time, 1, 10) ORDER BY date
        """, values).fetchall()

        quality_rows = conn.execute(f"""
            SELECT validation_status AS status, COUNT(*) AS count
            FROM incidents i WHERE 1=1 {filter_sql}
            GROUP BY validation_status
        """, values).fetchall()

        recent_rows = conn.execute(f"""
            SELECT call_id, incident_type, location, call_time, dispatch_time, arrival_time,
                   validation_status
            FROM incidents i WHERE 1=1 {filter_sql}
            ORDER BY call_time DESC LIMIT 8
        """, values).fetchall()

        map_rows = conn.execute(f"""
            SELECT call_id, incident_type, location, latitude, longitude,
                   total_response_time, severity, call_time
            FROM incidents i WHERE 1=1 {filter_sql}
              AND latitude IS NOT NULL AND longitude IS NOT NULL
            ORDER BY call_time DESC LIMIT 25
        """, values).fetchall()

    category_data = rows_to_dicts(category_rows)
    top_category = category_data[0] if category_data else None
    top_location = rows_to_dicts(location_rows)[0] if location_rows else None
    longest = rows_to_dicts(response_rows)[0] if response_rows else None

    insights = {
        "most_common_category": top_category,
        "top_location": top_location,
        "longest_response_category": longest,
        "valid_percentage": round((kpis["valid_records"] or 0) * 100 / kpis["total_calls"], 1) if kpis["total_calls"] else 0,
    }

    return jsonify({
        "kpis": kpis,
        "category_distribution": category_data,
        "response_by_category": rows_to_dicts(response_rows),
        "calls_by_location": rows_to_dicts(location_rows),
        "calls_over_time": rows_to_dicts(trend_rows),
        "quality_overview": rows_to_dicts(quality_rows),
        "recent_incidents": rows_to_dicts(recent_rows),
        "map_records": rows_to_dicts(map_rows),
        "insights": insights,
    })


@app.get("/api/incidents")
def incidents():
    search = request.args.get("search", "").strip()
    sort = request.args.get("sort", "call_time")
    direction = request.args.get("direction", "desc").lower()
    page = max(int(request.args.get("page", 1)), 1)
    per_page = min(max(int(request.args.get("per_page", 25)), 1), 100)

    allowed_sort = {"call_id", "call_time", "dispatch_time", "arrival_time", "incident_type", "location", "severity", "dispatch_interval", "arrival_interval", "total_response_time", "validation_status"}
    if sort not in allowed_sort:
        sort = "call_time"
    direction = "ASC" if direction == "asc" else "DESC"

    filter_sql, values = date_filter_sql("i", request.args)
    if search:
        filter_sql += " AND i.call_id LIKE ?"
        values.append(f"%{search}%")

    with connect_db() as conn:
        total = conn.execute(f"SELECT COUNT(*) FROM incidents i WHERE 1=1 {filter_sql}", values).fetchone()[0]
        rows = conn.execute(f"""
            SELECT * FROM incidents i WHERE 1=1 {filter_sql}
            ORDER BY {sort} {direction}
            LIMIT ? OFFSET ?
        """, values + [per_page, (page - 1) * per_page]).fetchall()

    return jsonify({"items": rows_to_dicts(rows), "total": total, "page": page, "per_page": per_page, "pages": max((total + per_page - 1) // per_page, 1)})


@app.get("/api/incidents/<call_id>")
def incident_detail(call_id):
    with connect_db() as conn:
        row = conn.execute("SELECT * FROM incidents WHERE call_id = ? ORDER BY id LIMIT 1", (call_id,)).fetchone()
    if not row:
        return jsonify({"error": "Incident not found"}), 404
    return jsonify(dict(row))


@app.get("/api/response-analysis")
def response_analysis():
    with connect_db() as conn:
        filter_sql, values = date_filter_sql("i", request.args)
        stats = dict(conn.execute(f"""
            SELECT AVG(dispatch_interval) avg_dispatch,
                   AVG(arrival_interval) avg_arrival,
                   AVG(total_response_time) avg_total,
                   MIN(total_response_time) min_total,
                   MAX(total_response_time) max_total
            FROM incidents i WHERE 1=1 {filter_sql}
        """, values).fetchone())
        by_category = conn.execute(f"""
            SELECT incident_type name, COUNT(*) count,
                   AVG(dispatch_interval) dispatch, AVG(arrival_interval) arrival,
                   AVG(total_response_time) total
            FROM incidents i WHERE 1=1 {filter_sql} AND total_response_time IS NOT NULL
            GROUP BY incident_type ORDER BY total DESC
        """, values).fetchall()
        by_location = conn.execute(f"""
            SELECT location name, COUNT(*) count,
                   AVG(dispatch_interval) dispatch, AVG(arrival_interval) arrival,
                   AVG(total_response_time) total
            FROM incidents i WHERE 1=1 {filter_sql} AND total_response_time IS NOT NULL
            GROUP BY location ORDER BY total DESC
        """, values).fetchall()
        trend = conn.execute(f"""
            SELECT substr(call_time, 1, 10) date, AVG(total_response_time) value
            FROM incidents i WHERE 1=1 {filter_sql} AND total_response_time IS NOT NULL
            GROUP BY substr(call_time, 1, 10) ORDER BY date
        """, values).fetchall()
        fastest = conn.execute(f"""
            SELECT call_id, incident_type, location, total_response_time
            FROM incidents i WHERE 1=1 {filter_sql} AND total_response_time IS NOT NULL
            ORDER BY total_response_time ASC LIMIT 5
        """, values).fetchall()
        slowest = conn.execute(f"""
            SELECT call_id, incident_type, location, total_response_time
            FROM incidents i WHERE 1=1 {filter_sql} AND total_response_time IS NOT NULL
            ORDER BY total_response_time DESC LIMIT 5
        """, values).fetchall()

    return jsonify({"stats": stats, "by_category": rows_to_dicts(by_category), "by_location": rows_to_dicts(by_location), "trend": rows_to_dicts(trend), "fastest": rows_to_dicts(fastest), "slowest": rows_to_dicts(slowest)})


@app.get("/api/incident-analysis")
def incident_analysis():
    with connect_db() as conn:
        filter_sql, values = date_filter_sql("i", request.args)
        categories = conn.execute(f"""
            SELECT incident_type name, COUNT(*) count,
                   AVG(dispatch_interval) dispatch, AVG(arrival_interval) arrival,
                   AVG(total_response_time) response
            FROM incidents i WHERE 1=1 {filter_sql}
            GROUP BY incident_type ORDER BY count DESC
        """, values).fetchall()
        severity = conn.execute(f"""
            SELECT severity name, COUNT(*) count FROM incidents i
            WHERE 1=1 {filter_sql} GROUP BY severity ORDER BY count DESC
        """, values).fetchall()
        trend = conn.execute(f"""
            SELECT substr(call_time, 1, 10) date, COUNT(*) count
            FROM incidents i WHERE 1=1 {filter_sql} AND call_time IS NOT NULL
            GROUP BY substr(call_time, 1, 10) ORDER BY date
        """, values).fetchall()
        location_counts = conn.execute(f"""
            SELECT location name, COUNT(*) count
            FROM incidents i WHERE 1=1 {filter_sql}
            GROUP BY location ORDER BY count DESC
        """, values).fetchall()
        hourly = conn.execute(f"""
            SELECT substr(call_time,12,2) hour, COUNT(*) count
            FROM incidents i WHERE 1=1 {filter_sql} AND call_time IS NOT NULL
            GROUP BY hour ORDER BY count DESC LIMIT 24
        """, values).fetchall()
        year_trends = conn.execute(f"""
            SELECT substr(call_time,1,4) year, COUNT(*) count
            FROM incidents i WHERE 1=1 {filter_sql} AND call_time IS NOT NULL
            GROUP BY year ORDER BY year
        """, values).fetchall()
        weekday = conn.execute(f"""
            SELECT CASE WHEN CAST(strftime('%w',call_time) AS INTEGER) IN (0,6)
                        THEN 'Weekend' ELSE 'Weekday' END name,
                   COUNT(*) count
            FROM incidents i WHERE 1=1 {filter_sql} AND call_time IS NOT NULL
            GROUP BY name
        """, values).fetchall()

    return jsonify({"categories": rows_to_dicts(categories), "severity": rows_to_dicts(severity), "trend": rows_to_dicts(trend), "location_counts": rows_to_dicts(location_counts), "hourly": rows_to_dicts(hourly), "year_trends": rows_to_dicts(year_trends), "weekday": rows_to_dicts(weekday)})


@app.get("/api/map-incidents")
def map_incidents():
    filter_sql, values = date_filter_sql("i", request.args)
    with connect_db() as conn:
        rows = conn.execute(f"""
            SELECT call_id, incident_type, location, latitude, longitude, severity,
                   call_time, dispatch_time, arrival_time, total_response_time,
                   unit_id, validation_status
            FROM incidents i
            WHERE 1=1 {filter_sql}
              AND latitude IS NOT NULL AND longitude IS NOT NULL
            ORDER BY call_time DESC LIMIT 5000
        """, values).fetchall()

        location_counts = conn.execute(f"""
            SELECT location name, COUNT(*) count
            FROM incidents i
            WHERE 1=1 {filter_sql}
            GROUP BY location ORDER BY count DESC
        """, values).fetchall()

    return jsonify({
        "incidents": rows_to_dicts(rows),
        "location_counts": rows_to_dicts(location_counts),
        "total_displayed": len(rows),
        "unit_markers": [],
        "unit_marker_notice": "No live or last-known unit coordinates are available in the database.",
    })


@app.get("/api/location-analysis")
def location_analysis():
    with connect_db() as conn:
        filter_sql, values = date_filter_sql("i", request.args)
        locations = conn.execute(f"""
            SELECT location name, COUNT(*) calls,
                   AVG(dispatch_interval) dispatch, AVG(arrival_interval) arrival,
                   AVG(total_response_time) response
            FROM incidents i WHERE 1=1 {filter_sql}
            GROUP BY location ORDER BY calls DESC
        """, values).fetchall()
        category_by_location = conn.execute(f"""
            SELECT location, incident_type, COUNT(*) count
            FROM incidents i WHERE 1=1 {filter_sql}
            GROUP BY location, incident_type ORDER BY location, count DESC
        """, values).fetchall()
        map_rows = conn.execute(f"""
            SELECT call_id, incident_type, location, latitude, longitude,
                   total_response_time, severity, call_time
            FROM incidents i WHERE 1=1 {filter_sql}
              AND latitude IS NOT NULL AND longitude IS NOT NULL
            LIMIT 500
        """, values).fetchall()

    return jsonify({"locations": rows_to_dicts(locations), "category_by_location": rows_to_dicts(category_by_location), "map_records": rows_to_dicts(map_rows), "has_map_coordinates": bool(map_rows)})


@app.get("/api/data-quality")
def data_quality():
    with connect_db() as conn:
        filter_sql, values = date_filter_sql("i", request.args)
        stats = dict(conn.execute(f"""
            SELECT COUNT(*) total,
                   SUM(CASE WHEN validation_status='Valid' THEN 1 ELSE 0 END) valid,
                   SUM(CASE WHEN validation_status!='Valid' THEN 1 ELSE 0 END) invalid,
                   SUM(CASE WHEN validation_status='Missing Timestamp' THEN 1 ELSE 0 END) missing,
                   SUM(CASE WHEN validation_status='Duplicate Record' THEN 1 ELSE 0 END) duplicate,
                   SUM(CASE WHEN validation_status='Incomplete Record' THEN 1 ELSE 0 END) incomplete
            FROM incidents i WHERE 1=1 {filter_sql}
        """, values).fetchone())
        results = conn.execute(f"""
            SELECT v.* FROM validation_results v
            JOIN incidents i ON i.call_id=v.call_id
            WHERE 1=1 {filter_sql.replace('i.', 'i.')}
            ORDER BY v.validation_id DESC LIMIT 500
        """, values).fetchall()

    return jsonify({"stats": stats, "validation_rows": rows_to_dicts(results)})


@app.get("/api/reports")
def reports():
    dashboard_response = dashboard().get_json()
    response_data = response_analysis().get_json()
    incident_data = incident_analysis().get_json()
    location_data = location_analysis().get_json()
    quality_data = data_quality().get_json()
    return jsonify({
        "dashboard": dashboard_response,
        "response": response_data,
        "incidents": incident_data,
        "locations": location_data,
        "quality": quality_data,
    })


@app.post("/api/upload")
def upload():
    if "file" not in request.files:
        return jsonify({"error": "No CSV file uploaded"}), 400
    uploaded = request.files["file"]
    if not uploaded.filename.lower().endswith(".csv"):
        return jsonify({"error": "Only CSV files are supported"}), 400
    try:
        dataframe = pd.read_csv(uploaded)
        count = replace_records(dataframe)
        return jsonify({"message": "CSV processed and stored successfully", "processed_records": count})
    except Exception as exc:
        return jsonify({"error": str(exc)}), 400


@app.post("/api/process")
def process_default():
    try:
        dataframe = pd.read_csv(DEFAULT_CSV)
        count = replace_records(dataframe)
        return jsonify({"message": "Historical data processed successfully", "processed_records": count})
    except Exception as exc:
        return jsonify({"error": str(exc)}), 400


@app.get("/api/export")
def export_csv():
    with connect_db() as conn:
        filter_sql, values = date_filter_sql("i", request.args)
        rows = conn.execute(f"SELECT * FROM incidents i WHERE 1=1 {filter_sql} ORDER BY call_time DESC", values).fetchall()
    dataframe = pd.DataFrame(rows_to_dicts(rows))
    output = io.StringIO()
    dataframe.to_csv(output, index=False)
    output.seek(0)
    return send_file(io.BytesIO(output.getvalue().encode("utf-8")), mimetype="text/csv", as_attachment=True, download_name="emergency_incidents.csv")


init_db()

if not DEFAULT_CSV.exists():
    raise RuntimeError(f"Missing historical dataset: {DEFAULT_CSV}")

with connect_db() as conn:
    if conn.execute("SELECT COUNT(*) FROM incidents").fetchone()[0] == 0:
        replace_records(pd.read_csv(DEFAULT_CSV))
    else:
        coord_updates = []
        for location_name, (latitude, longitude) in LOCATION_COORDINATES.items():
            coord_updates.append((latitude, longitude, location_name))
        conn.executemany("UPDATE incidents SET latitude=?, longitude=? WHERE location=? AND latitude IS NULL", coord_updates)


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=5000, debug=True)
