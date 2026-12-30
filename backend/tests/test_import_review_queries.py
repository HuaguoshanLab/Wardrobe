"""Batch review must preserve per-row validation without one query per item."""

from uuid import uuid4

import pytest
from sql_capture import capture_sql
from sqlalchemy import select

from app.db.lifecycle import GarmentSubtype
from app.db.models import Job
from app.db.session import session_factory
from app.db.wardrobe import ImportBatch, ImportRow, MediaAsset, Tag
from app.schemas.wardrobe import ImportDraft
from app.services.import_review import read_batch, view_row
from app.services.operations import owner_id

pytestmark = pytest.mark.integration


def seed_batch(size):
    def job(status):
        return Job(
            id=uuid4(),
            owner_id=owner,
            operation="review-test",
            idempotency_key=str(uuid4()),
            request_hash="0" * 64,
            status=status,
            input_snapshot={},
        )

    with session_factory().begin() as db:
        owner = owner_id(db)
        parent = job("succeeded")
        tag = Tag(id=uuid4(), owner_id=owner, name="旅行", normalized_name="旅行")
        db.add_all([parent, tag, GarmentSubtype(category="top", name="旧款", active=False)])
        db.flush()
        batch = ImportBatch(id=uuid4(), owner_id=owner, parent_job_id=parent.id, source="excel")
        db.add(batch)
        rows = []
        for i in range(size):
            media = MediaAsset(
                id=uuid4(),
                owner_id=owner,
                original_name=f"review-{i}.jpg",
                original_key=str(uuid4()),
                sha256="a" * 64,
                display_key=str(uuid4()),
                cutout_key=str(uuid4()) if i % 2 else None,
            )
            step = job("interrupted" if i % 2 else "failed")
            db.add_all([step, media])
            rows.append(
                ImportRow(
                    batch_id=batch.id,
                    row_number=i + 2,
                    filename=media.original_name,
                    image_asset_id=media.id,
                    draft=ImportDraft(
                        category="bottom" if i == 2 else "top",
                        subtype_name="旧款" if i in (1, 2) else "新款",
                        custom_tag_ids=[tag.id if i != 3 else uuid4()],
                        display_variant="cutout" if i % 2 else "original",
                    ).model_dump(mode="json"),
                    step_jobs={"analysis": str(step.id)},
                    conversion_status="succeeded",
                    analysis_status="running",
                    cutout_status="succeeded" if i % 2 else "not_requested",
                )
            )
        db.flush()
        db.add_all(rows)
    return batch.id


@pytest.mark.parametrize("size", [4, 100])
def test_review_queries_are_bounded_and_rows_match_individual_checks(clean_db, size):
    batch_id = seed_batch(size)
    with capture_sql() as statements:
        actual = read_batch(batch_id)
    with session_factory()() as db:
        rows = db.scalars(
            select(ImportRow).where(ImportRow.batch_id == batch_id).order_by(ImportRow.row_number)
        ).all()
        assert actual.rows == [view_row(db, row) for row in rows]
    assert len(actual.rows) == size
    assert [r.row_status for r in actual.rows[:4]] == ["ready", "invalid", "ready", "invalid"]
    assert actual.rows[0].analysis_status == "failed"
    assert actual.rows[1].analysis_status == "interrupted"
    assert "variant=cutout" in actual.rows[1].image_url
    assert len(statements) <= 7
