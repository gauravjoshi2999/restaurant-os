#!/usr/bin/env python3
"""Expand the Master Menu rehearsal to one PostgreSQL transaction."""
import re
from pathlib import Path

SQL_DIR = Path(__file__).resolve().parents[1] / "docs" / "sql"
INCLUDE = re.compile(r"\\ir (menu_channels_[a-z0-9_]+_candidate\.sql)")


def bundle() -> str:
    lines = []
    inputs = set()
    for line in (SQL_DIR / "menu_channels_rehearsal.sql").read_text().splitlines():
        match = INCLUDE.fullmatch(line.strip())
        if match:
            name = match[1]
            if name in inputs:
                raise ValueError(f"Repeated menu SQL input {name}")
            inputs.add(name)
            source = (SQL_DIR / name).read_text().rstrip()
            if any(row.lstrip().startswith("\\") for row in source.splitlines()):
                raise ValueError(f"Unexpected psql command in {name}")
            lines.extend((f"-- Source: {name}", source))
        elif line.lstrip().startswith("\\"):
            raise ValueError(f"Unexpected psql command: {line.strip()}")
        else:
            lines.append(line)

    transactions = [line.strip().upper() for line in lines if line.strip().upper() in {"BEGIN;", "COMMIT;", "ROLLBACK;"}]
    if transactions != ["BEGIN;", "ROLLBACK;"] or lines[-1].strip().upper() != "ROLLBACK;":
        raise ValueError("Master Menu rehearsal must end in a single rollback transaction")
    return "\n".join(lines) + "\n"


if __name__ == "__main__":
    print(bundle(), end="")
