"""Single-item editing is one write even when several records are affected."""

from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4

import pytest
from test_lifecycle import TODAY, act, history, read
from test_outfits import client, headers, wardrobe  # noqa: F401

from app.db.session import session_factory
from app.services.operations import receipt, save_receipt

pytestmark = pytest.mark.integration


def submit(gid, version, *, key=None, **fields):
    return client.post(
        f"/api/v1/garments/{gid}/edit",
        headers=key or headers(),
        json={"expected_version": version, "occurred_on": TODAY, **fields},
    )


def test_one_save_one_receipt_and_no_loss_of_laundry_state(wardrobe):  # noqa: F811
    gid = wardrobe[0]
    act(gid, "availability", {"availability": "unavailable", "unavailable_reason": "washing"})
    version = read(gid)["version"]
    key = headers()
    batch = {
        "changes": {"name": "白衬衫", "seasons": ["spring"]},
        "details": {
            "price": "0.00",
            "notes": "留给春天",
            "source": "gift",
            "condition": "good",
            "fit": "fits",
            "location": "  卧室  ",
            "storage": "stored",
        },
        "subtype_name": "薄衬衫",
        "decision": {"expected_version": 0, "state": "pending", "note": "换季复核"},
    }
    result = submit(gid, version, key=key, **batch)
    assert result.status_code == 200, result.text
    value = result.json()["data"]
    assert value == read(gid)
    assert value["name"] == "白衬衫" and value["subtype_id"]
    assert value["seasons"] == ["spring"]
    p = value["lifecycle"]
    assert p["price"] == "0.00" and p["location"] == "卧室" and p["fit"] == "fits"
    assert p["decision"] == "pending" and p["decision_reason"] == "换季复核"
    assert value["availability"] == "unavailable" and p["unavailable_reason"] == "washing"
    before = history(gid)
    assert [e["action"] for e in before["items"]] == [
        "decision",
        "storage",
        "condition",
        "profile",
        "availability",
    ]
    assert submit(gid, version, key=key, **batch).json()["data"] == value
    assert submit(gid, version, key=key, changes={"name": "另一次"}).status_code == 409
    assert history(gid) == before
    assert read(gid) == value


def test_old_edit_retry_still_matches_after_adding_wear(wardrobe):  # noqa: F811
    gid = wardrobe[0]
    key = headers()
    operation = f"garment-edit:{gid}"
    value = read(gid)
    old_request = {
        "expected_version": value["version"],
        "changes": {"name": value["name"]},
        "details": {},
        "subtype_name": None,
        "decision": None,
        "occurred_on": TODAY,
        "reason": "",
    }
    with session_factory().begin() as db:
        digest, _ = receipt(db, operation, key["Idempotency-Key"], old_request)
        save_receipt(db, operation, key["Idempotency-Key"], digest, value)
    response = submit(gid, value["version"], key=key, changes=old_request["changes"])
    assert response.status_code == 200, response.text
    assert response.json()["data"] == value == read(gid)
    changed = submit(
        gid, value["version"], key=key, changes=old_request["changes"], wear={"state": "washing"}
    )
    assert changed.status_code == 409
    assert read(gid) == value


def test_late_failure_rolls_back_subtype_attributes_events_and_decision(wardrobe):  # noqa: F811
    gid = wardrobe[0]
    before = read(gid)
    events = history(gid)
    name = str(uuid4())
    response = submit(
        gid,
        before["version"],
        changes={"name": "不会保存"},
        details={"source": "purchased", "condition": "worn", "storage": "stored"},
        subtype_name=name,
        decision={"state": "keep", "expected_version": 0, "note": " "},
    )
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "REASON_REQUIRED"
    assert read(gid) == before and history(gid) == events
    assert name not in [s["name"] for s in client.get("/api/v1/garment-subtypes").json()["data"]]


def test_check_both_versions_and_do_not_invent_wear_or_a_decision(wardrobe):  # noqa: F811
    gid = wardrobe[1]
    base = read(gid)
    version = base["version"]
    assert base["manual_decision"] is None
    choice = {"state": "observe", "note": "下个月再看", "expected_version": 0}
    saved = submit(gid, version, decision=choice).json()["data"]
    assert saved["manual_decision"] == {"version": 1, "note": "下个月再看", "state": "observe"}
    assert saved["version"] == version and saved["lifecycle"]["decision"] == "undecided"
    assert submit(gid, version, changes={"name": "冲突"}, decision=choice).status_code == 409
    assert read(gid) == saved
    saved = submit(gid, version, changes={"name": "新名称"}).json()["data"]
    assert saved["manual_decision"]["state"] == "observe"
    assert submit(gid, version, details={"condition": "worn"}).status_code == 409
    assert history(gid)["items"] == []
    assert "manual_decision" not in client.get("/api/v1/garments").json()["data"]["items"][0]


def test_cross_category_change_and_invalid_fields_are_safe(wardrobe):  # noqa: F811
    gid = wardrobe[0]
    value = submit(gid, 1, subtype_name="加厚衬衣").json()["data"]
    version = value["version"]
    for fields in (
        {},
        {"changes": {"category": "bottom"}},
        {"changes": {"availability": "unavailable"}},
        {"changes": {"display_variant": "cutout"}},
        {"changes": {"custom_tag_ids": [str(uuid4())]}},
        {"details": {"decision": "keep"}},
        {"details": {"unavailable_reason": "washing"}},
        {"details": {"price": "5.666"}},
        {"details": {"ownership": "retired"}},
        {"details": {"subtype_id": None}, "subtype_name": "重复"},
    ):
        assert submit(gid, version, **fields).status_code == 422, fields
    assert read(gid) == value
    changed = submit(gid, version, changes={"category": "bottom"}, subtype_name="薄长裤").json()[
        "data"
    ]
    assert changed["category"] == "bottom" and changed["subtype_id"] != value["subtype_id"]
    assert submit(gid, changed["version"], details={"subtype_id": None}).status_code == 200


def test_retired_and_concurrent_edits_keep_their_safeguards(wardrobe):  # noqa: F811
    gid = wardrobe[1]
    version = read(gid)["version"]
    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(
            pool.map(lambda note: submit(gid, version, details={"notes": note}), ["A", "B"])
        )
    assert sorted(r.status_code for r in results) == [200, 409]
    assert len(history(gid)["items"]) == 1
    assert act(gid, "retire", {"exit_reason": "gifted"}).status_code == 200
    old = read(gid)
    assert submit(gid, old["version"], details={"condition": "good"}).status_code == 409
    assert (
        submit(
            gid, old["version"], decision={"expected_version": 0, "state": "observe"}
        ).status_code
        == 422
    )
    assert read(gid) == old
    assert submit(gid, old["version"], details={"notes": "补充资料"}).status_code == 200


def test_one_status_save_keeps_independent_decisions_and_rolls_back_stale_writes(wardrobe):  # noqa: F811
    gid = wardrobe[0]
    version = read(gid)["version"]
    decision = {"state": "keep", "note": "经常穿", "expected_version": 0}
    key = headers()
    data = {"wear": {"state": "washing"}, "decision": decision}
    r = submit(gid, version, key=key, **data)
    assert r.status_code == 200, r.text
    saved = read(gid)
    assert r.json()["data"] == saved
    assert saved["availability"] == "unavailable"
    assert saved["lifecycle"]["unavailable_reason"] == "washing"
    assert saved["lifecycle"]["decision"] == "keep"
    assert saved["manual_decision"]["note"] == "经常穿"
    assert submit(gid, version, key=key, **data).json()["data"] == saved
    before = history(gid)
    assert [e["action"] for e in before["items"]] == ["decision", "availability"]
    stale = submit(gid, saved["version"], wear={"state": "available"}, decision=decision)
    assert stale.status_code == 409
    assert read(gid) == saved and history(gid) == before
    restored = submit(gid, saved["version"], wear={"state": "available"}).json()["data"]
    assert restored["availability"] == "available"
    assert restored["lifecycle"]["unavailable_reason"] is None
    assert restored["manual_decision"] == saved["manual_decision"]
    assert restored["lifecycle"]["decision_reason"] == "经常穿"


def test_status_repair_has_no_shortcut_and_checks_manual_version(wardrobe):  # noqa: F811
    gid = wardrobe[0]
    initial = read(gid)
    observe = {"state": "observe", "note": "", "expected_version": 0}
    v = initial["version"]
    assert submit(gid, v, wear={"state": "available", "after_repair": "good"}).status_code == 422
    assert (
        submit(gid, v, wear={"state": "repair"}, details={"condition": "good"}).status_code == 422
    )
    assert submit(gid, v, decision=observe).status_code == 200
    assert submit(gid, v, wear={"state": "repair"}, decision=observe).status_code == 409
    assert history(gid)["items"] == []
    repairing = submit(gid, v, wear={"state": "repair"}).json()["data"]
    assert repairing["lifecycle"]["condition"] == "needs_repair"
    assert repairing["lifecycle"]["unavailable_reason"] == "repair"
    assert repairing["manual_decision"]["state"] == "repair"
    v = repairing["version"]
    for state in ("washing", "available", "repair", "other", "unavailable"):
        assert submit(gid, v, wear={"state": state}).status_code == 422
    assert read(gid) == repairing
    wear = {"state": "washing", "after_repair": "worn"}
    choice = {
        "expected_version": repairing["manual_decision"]["version"],
        "state": "keep",
        "note": "已经修好",
    }
    result = submit(gid, v, wear=wear, decision=choice)
    assert result.status_code == 200, result.text
    saved = result.json()["data"]
    assert saved["manual_decision"]["state"] == "keep"
    assert saved["lifecycle"]["condition"] == "worn"
    assert saved["lifecycle"]["unavailable_reason"] == "washing"
    assert [e["action"] for e in history(gid)["items"]] == [
        "decision",
        "repair_complete",
        "repair_start",
    ]
    assert act(gid, "retire", {"exit_reason": "gifted"}).status_code == 200
    exited = read(gid)
    assert submit(gid, exited["version"], wear={"state": "available"}).status_code == 409
    assert read(gid) == exited
