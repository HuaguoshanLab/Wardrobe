"""历史换季快照在下线后仍可随备份恢复。"""

from uuid import uuid4

import pytest
from test_backups import confirm, controls, export, validate  # noqa: F401
from test_outfits import client, wardrobe  # noqa: F401

from app.backup import control, database, workflow
from app.db.seasonal import SeasonalAction, SeasonalItem, SeasonalSession
from app.db.session import session_factory

pytestmark = [pytest.mark.integration, pytest.mark.usefixtures("wardrobe")]


def test_full_restore_preserves_progress_actions_summary_and_media(wardrobe):  # noqa: F811
    active, completed, action = uuid4(), uuid4(), uuid4()
    gid = wardrobe[0]
    summary = {"count": 1}
    snapshot = {"name": "已记录"}
    with session_factory().begin() as db:
        db.add(SeasonalSession(id=active, season="spring", scope="all", categories=[]))
        db.add(
            SeasonalSession(
                id=completed,
                season="summer",
                scope="all",
                categories=[],
                stage="completed",
                summary=summary,
            )
        )
        db.flush()
        db.add(
            SeasonalItem(
                session_id=active,
                garment_id=gid,
                snapshot=snapshot,
                reviewed_version=1,
                todo="待看",
            )
        )
        db.add(
            SeasonalAction(
                id=action,
                session_id=active,
                garment_id=gid,
                payload={"action": "storage"},
                result={"success": True},
            )
        )
    _, path = export()
    staged = validate(path)
    assert staged.status == "ready", staged.message
    with session_factory().begin() as db:
        db.get(SeasonalSession, active).stage = "summary"
        db.get(SeasonalSession, completed).summary = None
    workflow.process(confirm(staged))
    assert control.require(staged.restore_id).status == "succeeded"
    with session_factory()() as db:
        assert db.get(SeasonalSession, active).stage == "review"
        assert db.get(SeasonalSession, completed).summary == summary
        assert db.get(SeasonalItem, (active, gid)).snapshot == snapshot
        assert db.get(SeasonalAction, action).result == {"success": True}
    assert client.get(f"/api/v1/seasonal-sessions/{active}").status_code == 404
    output = path.parent / "w4-roundtrip.json"
    database.export_data(output)
    data = database.load_data(output)
    assert all(
        data[f"public.{t}"] for t in ["seasonal_sessions", "seasonal_items", "seasonal_actions"]
    )
    assert database.media_keys(data)
