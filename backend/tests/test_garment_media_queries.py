import re
from contextlib import contextmanager
from uuid import uuid4

import pytest
from sqlalchemy import event
from test_outfit_failures import enqueue
from test_outfits import session

from app.agent.outfits import generate
from app.db.session import get_engine, session_factory
from app.db.wardrobe import Garment, MediaAsset
from app.media.storage import store_bytes
from app.schemas.wardrobe import Attributes
from app.services.catalog import list_garments
from app.services.operations import owner_id
from app.services.outfits.commit import commit_result
from app.services.outfits.context import prepare_context

pytestmark = pytest.mark.integration


@contextmanager
def media_reads():
    statements = []

    def count(conn, cursor, statement, params, context, executemany):
        if re.search(r"\b(?:FROM|JOIN)\s+media_assets\b", statement, re.IGNORECASE):
            statements.append(statement)

    engine = get_engine()
    event.listen(engine, "before_cursor_execute", count)
    try:
        yield statements
    finally:
        event.remove(engine, "before_cursor_execute", count)


def test_catalog_candidates_and_snapshots_read_media_in_bulk(clean_db):
    expected_urls = {}
    with session_factory().begin() as db:
        owner = owner_id(db)
        for category in ["top", "bottom", "shoes", "outerwear"]:
            display, digest = store_bytes(category.encode(), "display")
            cutout, _ = store_bytes(category.encode(), "cutout")
            media = MediaAsset(
                id=uuid4(),
                owner_id=owner,
                original_name=category,
                original_key=display,
                sha256=digest,
                display_key=display,
                cutout_key=cutout,
            )
            db.add(media)
            db.flush()
            for variant in ("original", "cutout"):
                garment = Garment(
                    id=uuid4(),
                    owner_id=owner,
                    image_asset_id=media.id,
                    attributes=Attributes(category=category, display_variant=variant).model_dump(
                        mode="json"
                    ),
                )
                db.add(garment)
                expected_urls[str(garment.id)] = f"/api/v1/media/{media.id}?variant={variant}"

    with media_reads() as reads:
        page = list_garments(20, None, "", None, None, None, None, None)
    assert {str(g.id): g.image_url for g in page.items} == expected_urls
    assert len(reads) == 1

    job_id, token = enqueue(session())
    with media_reads() as reads:
        candidates = prepare_context(job_id, token)["candidates"]
    assert {g["id"]: g["image_url"] for g in candidates} == expected_urls
    assert len(reads) == 1

    generate({"job_id": str(job_id), "lease_token": str(token)})
    with media_reads() as reads:
        commit_result(job_id, token)
    assert len(reads) == 1
