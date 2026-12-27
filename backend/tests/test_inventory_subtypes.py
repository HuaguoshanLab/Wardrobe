from uuid import UUID

import pytest
from test_lifecycle import act, read
from test_outfits import client, headers, wardrobe  # noqa: F401

from app.db.lifecycle import GarmentSubtype
from app.db.session import session_factory

pytestmark = [pytest.mark.integration, pytest.mark.usefixtures("wardrobe")]


def subtype(category="top", name="衬衫"):
    r = client.post(
        "/api/v1/garment-subtypes", headers=headers(), json={"category": category, "name": name}
    )
    assert r.status_code == 201, r.text
    return r.json()["data"]


def test_old_subtype_cannot_be_edited_via_inventory_and_existing_links_survive(wardrobe):  # noqa: F811
    s = subtype()
    sid = s["id"]
    assert act(wardrobe[0], "profile", {"subtype_id": sid}).status_code == 200
    assert act(wardrobe[2], "profile", {"subtype_id": sid}).status_code == 422
    assert client.get(f"/api/v1/garment-subtypes/{sid}/impact").status_code == 404
    assert (
        client.patch(
            f"/api/v1/garment-subtypes/{sid}", headers=headers(), json={"active": False}
        ).status_code
        == 404
    )
    assert client.get("/api/v1/garment-subtypes").json()["data"] == [s]
    with session_factory().begin() as db:
        db.get(GarmentSubtype, UUID(sid)).active = False
    assert act(wardrobe[1], "profile", {"subtype_id": sid}).status_code == 422
    old = read(wardrobe[0])
    assert old["subtype_id"] == sid
    assert (
        client.patch(
            f"/api/v1/garments/{wardrobe[0]}",
            json={"expected_version": old["version"], "changes": {"name": "仍可编辑旧关联"}},
        ).status_code
        == 200
    )
    assert read(wardrobe[0])["subtype_id"] == sid
