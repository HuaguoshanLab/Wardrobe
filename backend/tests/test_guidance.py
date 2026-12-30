from datetime import UTC, datetime
from uuid import uuid4

from app.schemas.outfits import ItemSnapshot, RevisionView


def item(slot, **attrs):
    return ItemSnapshot(
        slot=slot, source="wardrobe", item_id=uuid4(), attributes={"category": slot, **attrs}
    )


def view(items, notes, **request):
    return RevisionView(
        id=uuid4(),
        run_id=None,
        session_id=None,
        parent_revision_id=None,
        items=items,
        reason="原始说明",
        unmet_requirements=notes,
        request_snapshot=request,
        weather_snapshot={},
        provider_mode="fake",
        created_at=datetime.now(UTC),
    )


def test_reference_summary_uses_only_verified_matches_and_preserves_saved_notes():
    notes = ["外套未完全匹配灰色。", "本方案缺少包。", "实际叠穿效果无法确认。"]
    result = view(
        [
            item("top", color_codes=["white"]),
            item("bottom", color_codes=["gray"]),
            item("outerwear", color_codes=["brown"]),
        ],
        notes,
        reference_clues=[
            {"category": "outerwear", "color_codes": ["gray"]},
            {"category": "top", "color_codes": ["white"]},
            {"category": "bottom", "color_codes": ["gray"]},
            {"category": "bag"},
        ],
    )
    assert result.guidance.summary == "保留了白色上装和灰色下装的配色，这套未搭配包。"
    assert result.guidance.attention == []
    assert result.unmet_requirements == notes
    assert RevisionView.model_validate(result.model_dump()).model_dump() == result.model_dump()


def test_reference_unknown_does_not_match_color_or_count_twice():
    result = view(
        [item("top")],
        [],
        reference_clues=[{"category": "top", "color_codes": ["white"]}, {"category": "top"}],
    )
    assert result.guidance.summary == "这套未搭配另一件上装。"
    assert view([item("top")], [], reference_clues=[{}]).guidance.summary == ""


def test_daily_decisions_do_not_depend_on_model_text_or_count_soft_preferences():
    known = [item("dress", warmth="light", occasion_codes=["daily"]), item("shoes", warmth="light")]
    notes = ["风格未标注", "季节未标注", "上衣的场合与本次条件不匹配"]
    assert not view(known, notes).guidance.attention
    result = view(known[:1], notes, requirements={"occasion_codes": ["work"]})
    assert result.guidance.attention == ["还需要配一双鞋。", "部分单品与所选场合不符。"]
    cold = view([item("top"), item("bottom"), item("shoes")], ["保暖程度未知"] * 4)
    assert cold.guidance.attention == ["部分单品保暖程度未知，出门前留意气温。"]
