"""验证旧链接没有可调用的后端入口，批量操作保持可用。"""

from uuid import uuid4

import pytest
from test_outfits import client, headers, wardrobe  # noqa: F401

from app.main import app

RETIRED = {
    "wardrobe/care": ["GET"],
    "wardrobe/usage": ["GET"],
    "inventory/configs": ["GET"],
    "inventory/estimate": ["POST"],
    "inventory/spring": ["GET", "POST"],
    "garment-subtypes/suggestions": ["GET"],
    "garment-subtypes/{id}/impact": ["GET"],
    "garment-subtypes/{id}": ["PATCH"],
    "organization": ["GET"],
    "organization/{id}": ["GET"],
    "organization/{id}/decision": ["POST"],
    "organization/{id}/exit-impact": ["GET"],
    "organization/{id}/process": ["POST"],
    "supply-plans": ["GET"],
    "supply-plans/{id}": ["GET", "POST"],
    "supply-plans/{id}/link": ["POST"],
    "supply-plans/{id}/cancel-remaining": ["POST"],
    "seasonal-sessions": ["GET", "POST"],
    "seasonal-sessions/{id}": ["GET"],
    "seasonal-sessions/{id}/progress": ["POST"],
    "seasonal-sessions/{id}/actions": ["POST"],
    "seasonal-sessions/{id}/complete": ["POST"],
}


def test_published_contract_only_includes_wardrobe_batch_actions():
    schema = app.openapi()
    paths = schema["paths"]
    assert set(paths["/api/v1/wardrobe/care/actions"]) == {"post"}
    for path in paths:
        assert not path.startswith(
            (
                "/api/v1/inventory",
                "/api/v1/organization",
                "/api/v1/supply-plans",
                "/api/v1/seasonal-sessions",
                "/api/v1/garment-subtypes/",
            )
        )
    assert "/api/v1/wardrobe/care" not in paths
    assert "/api/v1/wardrobe/usage" not in paths
    fields = schema["components"]["schemas"]
    assert "decision" not in fields["GarmentEdit"]["properties"]
    assert "decision" not in fields["LifecycleInput"]["properties"]["action"]["enum"]
    assert "manual_decision" not in fields["GarmentView"]["properties"]


@pytest.mark.integration
def test_all_retired_methods_return_not_found_and_leave_wardrobe_unchanged(wardrobe):  # noqa: F811
    before = client.get("/api/v1/garments").json()["data"]
    for endpoint, methods in RETIRED.items():
        url = "/api/v1/" + endpoint.format(
            id=wardrobe[0] if endpoint.startswith("organization/") else uuid4()
        )
        for method in methods:
            response = client.request(method, url, headers=headers())
            assert response.status_code == 404, (method, url, response.text)
    assert client.get("/api/v1/garments").json()["data"] == before
