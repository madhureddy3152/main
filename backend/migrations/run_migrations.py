import os
import sys
from pathlib import Path

# Ensure backend root is on sys.path
backend_dir = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(backend_dir))

from sqlalchemy import text
from app.db.session import engine

def run_migrations():
    migrations_dir = Path(__file__).resolve().parent
    sql_files = sorted(migrations_dir.glob("*.sql"))
    
    if not sql_files:
        print("No SQL migration files found.")
        return

    print(f"Discovered {len(sql_files)} migration files.")
    with engine.connect() as conn:
        for sql_file in sql_files:
            print(f"Applying migration: {sql_file.name}...")
            content = sql_file.read_text(encoding="utf-8")
            # Execute statements
            statements = [s.strip() for s in content.split(";") if s.strip()]
            for stmt in statements:
                conn.execute(text(stmt))
            conn.commit()
            print(f"Migration {sql_file.name} applied successfully.")

if __name__ == "__main__":
    run_migrations()
