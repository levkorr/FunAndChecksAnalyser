import argparse
import json
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.request import urlopen


MOSCOW = timezone(timedelta(hours=3))
HISTORY = Path(__file__).resolve().parent / "history.json"


def read_json(source):
    if source.startswith(("https://", "http://")):
        with urlopen(source, timeout=30) as response:
            return json.load(response)
    return json.loads(Path(source).read_text(encoding="utf-8-sig"))


def result_rows(payload):
    while isinstance(payload, dict):
        keys = [key for key in ("userResults", "results", "data", "items", "content", "rows")
                if isinstance(payload.get(key), (dict, list))]
        if len(keys) != 1:
            break
        if payload.get("next") or (payload.get("totalPages") or 0) > 1:
            raise ValueError("Results are paginated. Fetch all pages before saving.")
        payload = payload[keys[0]]
    if not isinstance(payload, list) or any(not isinstance(row, dict) or not row for row in payload):
        raise ValueError("Expected a results array containing JSON objects.")
    return payload


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--results-file", help="Import an existing JSON export for subject 1")
    parser.add_argument("--date", type=lambda value: datetime.strptime(value, "%Y-%m-%d").date())
    parser.add_argument("--base-url", default="https://funandchecks.ru")
    parser.add_argument("--history", type=Path, default=HISTORY)
    args = parser.parse_args()
    if args.date and not args.results_file:
        parser.error("--date requires --results-file")

    now = datetime.now(MOSCOW)
    date = (args.date or now.date()).isoformat()
    history = read_json(str(args.history)) if args.history.exists() else {}
    if date in history:
        print(f"Snapshot for {date} already exists")
        return
    source = args.results_file or f"{args.base_url.rstrip('/')}/api/results/subjects/1"
    payload = read_json(source)
    rows = result_rows(payload)
    snapshot = {"collectedAt": now.isoformat(timespec="seconds"), "rows": rows}
    if isinstance(payload, dict) and isinstance(payload.get("taskHeaders"), list):
        snapshot["taskHeaders"] = payload["taskHeaders"]
    history[date] = snapshot
    temporary = args.history.with_suffix(".tmp")
    temporary.write_text(json.dumps(history, ensure_ascii=False, sort_keys=True, separators=(",", ":")) + "\n", encoding="utf-8")
    temporary.replace(args.history)
    print(f"Saved {len(rows)} results for {date}")


if __name__ == "__main__":
    main()
