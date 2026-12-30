from uuid import uuid4

import pytest

from app.core.errors import AppError
from app.domain.travel import check_inventory, validate_plan
from app.providers.travel import fake
from app.schemas.travel import ModelTravel, TravelInput


@pytest.mark.parametrize(
    "required, possible",
    [
        (["dress", "shoes"] + ["bag"] * 18, True),
        (["top", "bottom", "shoes"] + ["bag"] * 17, True),
        (["bag"] * 18, True),
        (["bag"] * 19, False),
        (["dress"] + ["bag"] * 19, False),
    ],
)
def test_must_bring_items_can_already_cover_daily_categories(required, possible):
    candidates = {
        str(uuid4()): {"category": category}
        for category in [*required, "shoes", "top", "bottom", "dress"]
    }
    request = TravelInput.model_validate(
        {
            "name": "一日游",
            "city": {"name": "深圳", "adm1": "广东省", "source": "manual"},
            "days": [{"date": "2026-12-29"}],
            "required_garment_ids": list(candidates)[: len(required)],
        }
    )
    if not possible:
        with pytest.raises(AppError, match="超过 20 件"):
            check_inventory(request, candidates, {})
        return
    check_inventory(request, candidates, {})
    result = fake(
        {"request": request.model_dump(mode="json"), "candidates": candidates, "preserved": {}}
    )
    plan = ModelTravel.model_validate(result)
    assert len(plan.days[0].garment_ids) == 20
    validate_plan(request, plan, candidates, {})
