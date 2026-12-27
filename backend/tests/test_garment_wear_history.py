from datetime import timedelta
from uuid import uuid4

import pytest
from sqlalchemy import event, func, select
from test_outfits import client
from test_outfits import wardrobe as wardrobe
from test_rotation import record, today

from app.db.collections import WearRecord
from app.db.models import utcnow
from app.db.outfits import ModelCall, OutfitRevision
from app.db.session import get_engine, session_factory
from app.db.wardrobe import Garment
from app.services.catalog import list_garments
from app.services.wear_stats import wear_rollup

pytestmark = pytest.mark.integration


def history(gid):
    return client.get(f"/api/v1/garments/{gid}/lifecycle").json()["data"]


def data_for(gid, days=None):
    start = today() - timedelta(days=days - 1) if days else None
    stats = wear_rollup(start, today(), gid)
    with session_factory()() as db:
        return db.execute(select(stats)).one_or_none()


def test_exact_windows_dedup_current_inventory_and_recent_date(wardrobe):
    a, b, c, d, e, f = wardrobe
    for _ in range(105):
        record([a, b])
    for day in [29, 30, 89, 90]:
        record([a], day)
    record([f], 95)
    record([c, d, e], 3)
    with session_factory().begin() as db:
        db.get(Garment, c).ownership = "retired"
        db.get(Garment, d).deleted_at = utcnow()
        db.get(Garment, e).is_demo = True
        g = db.get(Garment, b)
        g.attributes = {**g.attributes, "availability": "unavailable"}
    assert client.get("/api/v1/wardrobe/usage?range=30").status_code == 404
    assert data_for(a, 30).wear_days == 2
    assert data_for(b, 30).wear_days == 1
    assert data_for(a, 90).wear_days == 4
    assert data_for(f, 30).wear_days == 0
    assert data_for(f).last_worn_on == today() - timedelta(days=95)
    assert history(a)["wear_days"] == 5
    assert history(c)["wear_days"] == 1
    assert client.get(f"/api/v1/garments/{d}/lifecycle").status_code == 404
    assert history(b)["wear_days"] == 1
    with session_factory()() as db:
        assert db.scalar(select(func.count()).select_from(ModelCall)) == 0


def test_record_edit_delete_duplicate_items_and_mixed_sources(wardrobe):
    a = wardrobe[0]
    first, second = record([a]), record([a])
    with session_factory().begin() as db:
        rev = db.get(OutfitRevision, db.get(WearRecord, second).revision_id)
        rev.items = (
            rev.items + rev.items + [{"source": "suggestion", "garment_id": str(wardrobe[1])}]
        )
    assert data_for(a, 30).wear_days == 1
    with session_factory().begin() as db:
        db.get(WearRecord, first).worn_on = today() - timedelta(days=31)
    assert data_for(a, 30).wear_days == 1
    with session_factory().begin() as db:
        db.delete(db.get(WearRecord, second))
    assert data_for(a, 30).wear_days == 0
    assert history(a)["wear_days"] == 1
    assert history(wardrobe[1])["wear_days"] == 0


def test_empty_inventory_and_zero_records(clean_db):
    assert client.get("/api/v1/garments").json()["data"] == {"items": [], "next_cursor": None}
    assert data_for(uuid4()) is None
    for query in ["range=7", "view=invalid", "offset=-1", "limit=101"]:
        assert client.get("/api/v1/wardrobe/usage?" + query).status_code == 404


def test_pagination_500_items_and_bounded_sql(wardrobe):
    import time

    with session_factory().begin() as db:
        source = db.get(Garment, wardrobe[0])
        for n in range(494):
            db.add(
                Garment(
                    id=uuid4(),
                    owner_id=source.owner_id,
                    image_asset_id=source.image_asset_id,
                    attributes={**source.attributes, "name": f"item-{n}"},
                )
            )
    for day in range(125):
        record(wardrobe[:3], day)
    statements = []

    def garments(cursor=None):
        return list_garments(20, cursor, "", None, None, None, None, None)

    def capture(conn, cursor, statement, parameters, context, executemany):
        statements.append(statement)

    event.listen(get_engine(), "before_cursor_execute", capture)
    try:
        started = time.perf_counter()
        first = garments()
        elapsed = time.perf_counter() - started
    finally:
        event.remove(get_engine(), "before_cursor_execute", capture)
    assert len(statements) == 1
    assert len(first.items) == 20
    found = [i.id for i in first.items]
    cursor = first.next_cursor
    while cursor:
        page = garments(cursor)
        found.extend(i.id for i in page.items)
        cursor = page.next_cursor
    assert len(found) == len(set(found)) == 500
    assert history(wardrobe[0])["wear_days"] == 125
    print(
        f"衣橱分页 500 件、125 条记录，SQL 数量为 {len(statements)} "
        f"首页耗时（毫秒）为 {elapsed * 1000:.2f}"
    )


def test_generated_and_manual_sources_count_one_day(wardrobe):
    from test_outfits import generate, session

    saved, _ = generate(session())
    rev = saved["revisions"][0]
    from uuid import UUID

    ids = [UUID(i["garment_id"]) for i in rev["items"] if i["source"] == "wardrobe"]
    record(ids)
    with session_factory().begin() as db:
        db.add(WearRecord(revision_id=UUID(rev["id"]), worn_on=today()))
    assert all(history(gid)["wear_days"] == 1 for gid in ids)
