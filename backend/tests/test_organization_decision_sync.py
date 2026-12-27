"""下线的整理功能不再影响单品的穿着、维修和退出状态。"""

import pytest
from sqlalchemy import select
from test_care import batch, item
from test_lifecycle import act, read
from test_outfits import client, wardrobe  # noqa: F401

from app.db.organization import OrganizationDecision
from app.db.session import session_factory
from app.db.wardrobe import Garment

pytestmark = pytest.mark.integration


@pytest.mark.parametrize("state", ["keep", "pending", "observe"])
def test_archived_decisions_are_read_only_during_item_changes(wardrobe, state):  # noqa: F811
    gid = wardrobe[0]
    with session_factory().begin() as db:
        db.add(
            OrganizationDecision(
                garment_id=gid,
                reason_key="manual",
                reason="历史",
                state=state,
                note="原备注",
                version=3,
            )
        )
        db.get(Garment, gid).lifecycle = {"decision": "pending", "decision_reason": "保留历史"}
    assert "manual_decision" not in read(gid)
    assert batch([item(gid)]).json()["data"]["items"][0]["success"]
    assert batch([item(gid, "wash_done", 2)]).json()["data"]["items"][0]["success"]
    assert act(gid, "repair_start").status_code == 200
    assert (
        act(gid, "repair_complete", {"condition": "good", "availability": "available"}).status_code
        == 200
    )
    assert act(gid, "retire", {"exit_reason": "gifted"}).status_code == 200
    assert client.get(f"/api/v1/organization/{gid}").status_code == 404
    with session_factory()() as db:
        entry = db.scalars(select(OrganizationDecision)).one()
        assert (entry.state, entry.note, entry.version) == (state, "原备注", 3)
        assert db.get(Garment, gid).lifecycle["decision_reason"] == "保留历史"
