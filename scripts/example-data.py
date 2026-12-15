"""Rebuild examples/data/*.csv from ERCOT's published files.

    pip install openpyxl
    python scripts/example-data.py native_load_2021.zip fuel_mix_previous_years.zip

The two files, which need no account:

    https://www.ercot.com/files/docs/2021/11/12/Native_Load_2021.zip
        (from https://www.ercot.com/gridinfo/load/load_hist)
    https://www.ercot.com/files/docs/2021/03/10/FuelMixReport_PreviousYears.zip
        (from https://www.ercot.com/gridinfo/generation)

ERCOT labels an hour, or a quarter of one, by when it ends, and publishes the
average over it. Each value is written here at the middle of its interval.
"""

import io
import sys
import zipfile
from datetime import datetime, timedelta
from pathlib import Path

import openpyxl

OUT = Path(__file__).resolve().parent.parent / "examples" / "data"


def workbook(archive: str, name: str):
    with zipfile.ZipFile(archive) as z:
        member = next(n for n in z.namelist() if n.lower().endswith(name.lower()))
        return openpyxl.load_workbook(io.BytesIO(z.read(member)), read_only=True, data_only=True)


def write(name: str, notes: list[str], column: str, rows: list[tuple[datetime, str, float]]) -> None:
    lines = [f"# {note}" for note in notes] + [f"time,{column}"]
    for at, offset, value in rows:
        seconds = at.strftime(":%S") if at.second else ""
        lines.append(f"{at:%Y-%m-%dT%H:%M}{seconds}{offset},{value:.3f}")
    (OUT / name).write_text("\n".join(lines) + "\n")
    print(f"wrote {name}: {len(rows)} rows, {min(r[2] for r in rows):.3f} to {max(r[2] for r in rows):.3f}")


def blackout(archive: str) -> None:
    rows = []
    sheet = workbook(archive, "Native_Load_2021.xlsx").worksheets[0]
    for label, *values in sheet.iter_rows(min_row=2, values_only=True):
        # "02/14/2021 20:00" is the hour from 19:00 to 20:00; "24:00" ends the day.
        day, hour = str(label).split()[:2]
        end = datetime.strptime(day, "%m/%d/%Y") + timedelta(hours=int(hour[:2]))
        if datetime(2021, 2, 12) < end <= datetime(2021, 2, 20):
            rows.append((end - timedelta(minutes=30), "-06:00", float(values[-1]) / 1000))
    notes = [
        "Electricity use in Texas (the ERCOT grid), February 12 to 19, 2021, in gigawatts.",
        "Source: ERCOT, Hourly Load Data Archives, https://www.ercot.com/gridinfo/load/load_hist",
        "Hourly averages, each at the middle of its hour. Made by scripts/example-data.py.",
    ]
    write("blackout-2021.csv", notes, "gw", rows)


def eclipse(archive: str) -> None:
    rows = []
    sheet = workbook(archive, "IntGenbyFuel2024.xlsx")["Apr"]
    for date, fuel, _kind, _total, *values in sheet.iter_rows(min_row=2, values_only=True):
        if fuel != "Solar" or date not in (datetime(2024, 4, 7), datetime(2024, 4, 8)):
            continue
        # 96 quarter hours, from the one ending 0:15, in megawatt-hours each.
        for i, mwh in enumerate(values[:96]):
            rows.append((date + timedelta(minutes=15 * i + 7, seconds=30), "-05:00", float(mwh or 0) * 4 / 1000))
    notes = [
        "Solar power on the Texas grid (ERCOT), April 7 and 8, 2024, in gigawatts.",
        "Source: ERCOT, Fuel Mix Report, https://www.ercot.com/gridinfo/generation",
        "15-minute averages, each at the middle of its interval. Made by scripts/example-data.py.",
    ]
    write("eclipse-2024.csv", notes, "gw", rows)


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    blackout(sys.argv[1])
    eclipse(sys.argv[2])
