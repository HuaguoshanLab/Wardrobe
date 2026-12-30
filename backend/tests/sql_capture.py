"""Count statements for the operation being measured, excluding fixture setup."""

from contextlib import contextmanager

from sqlalchemy import event

from app.db.session import get_engine


@contextmanager
def capture_sql():
    statements = []

    def capture(conn, cursor, statement, params, context, executemany):
        statements.append(statement)

    engine = get_engine()
    event.listen(engine, "before_cursor_execute", capture)
    try:
        yield statements
    finally:
        event.remove(engine, "before_cursor_execute", capture)
