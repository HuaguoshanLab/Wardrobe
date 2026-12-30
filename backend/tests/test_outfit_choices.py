from uuid import uuid4

import pytest
from pydantic import ValidationError
from test_rotation_domain import IDS, context

from app.core.errors import AppError
from app.domain.outfit_explanations import condition_notes
from app.domain.outfits import can_replace, validate_proposals
from app.providers.outfit_fake import fake_outfits
from app.schemas.outfits import Intent, ItemSnapshot, ModelOutfits, Proposal


def test_provider_schema_only_requests_choices_and_accepts_category_alone():
    schema = ModelOutfits.model_json_schema()
    assert set(schema["properties"]) == {"outfits"}
    assert schema["required"] == ["outfits"]
    assert set(schema["$defs"]["Proposal"]["properties"]) == {
        "garment_ids",
        "aesthetic_codes",
        "suggestions",
    }
    assert set(schema["$defs"]["Suggestion"]["properties"]) == {"category"}
    raw = {"garment_ids": IDS[:1], "suggestions": [{"category": "shoes"}]}
    result = validate_proposals(
        ModelOutfits(outfits=[Proposal.model_validate(raw)]), context(), None
    )
    assert result.outfits[0].suggestions[0].category == "shoes"


def test_server_checks_never_overflow_legacy_provider_field():
    c = context()
    c.requirements.occasion_codes = ["daily"]
    c.requirements.season_codes = ["spring"]
    c.requirements.custom_tag_ids = [uuid4()]
    c.preferences = {"style_codes": ["casual"]}
    for index, item in enumerate(c.candidates):
        item.update(name=f"衣服{index}", warmth=None)
    result = validate_proposals(ModelOutfits(outfits=[Proposal(garment_ids=IDS)]), c, None)
    assert ModelOutfits.model_validate(result.model_dump(mode="json")) == result
    assert len(condition_notes(c.candidates, c)) == 33
    with pytest.raises(ValidationError):
        Proposal(garment_ids=IDS, unmet_requirements=["模型说明"] * 21)


def test_proposals_salvage_only_valid_distinct_choices_and_keep_locks():
    c = context()
    c.locked_garment_ids = [IDS[0]]
    valid = [IDS[0], IDS[2], IDS[4]]
    result = validate_proposals(
        ModelOutfits(
            outfits=[
                Proposal(garment_ids=[IDS[1], IDS[2], IDS[4]]),
                Proposal(garment_ids=valid),
                Proposal(garment_ids=list(reversed(valid))),
            ]
        ),
        c,
        None,
    )
    assert [p.garment_ids for p in result.outfits] == [valid]
    c.locked_garment_ids = [uuid4()]
    with pytest.raises(AppError) as error:
        validate_proposals(result, c, None)
    assert error.value.code == "CONSTRAINT_CONFLICT"


@pytest.mark.parametrize(
    "bad",
    [
        {"reason": "https://example.org"},
        {"unmet_requirements": ["www.example.org"]},
        {"suggestions": [{"category": "bag", "description": "http://example.org"}]},
        {"garment_ids": [uuid4()]},
        {"garment_ids": [IDS[2], IDS[2]]},
    ],
)
def test_legacy_text_and_invalid_items_are_checked_per_outfit(bad):
    rejected = Proposal.model_validate({"garment_ids": IDS[:1], **bad})
    valid = Proposal(garment_ids=[IDS[0], IDS[3], IDS[4]])
    result = validate_proposals(ModelOutfits(outfits=[rejected, valid]), context(), None)
    assert result.outfits == [valid]
    with pytest.raises(AppError) as error:
        validate_proposals(ModelOutfits(outfits=[rejected]), context(), None)
    assert error.value.code == "INVALID_MODEL_OUTPUT"


def test_replacing_an_accessory_cannot_just_remove_it_or_add_two():
    c = context()
    c.base_items = [
        ItemSnapshot(item_id=uuid4(), garment_id=IDS[i], slot=slot, source="wardrobe")
        for i, slot in [(0, "top"), (2, "bottom"), (4, "shoes"), (6, "bag")]
    ]
    for i in (1, 3, 6):
        c.candidates[i]["category"] = "bag"
    intent = Intent(scope="replace_items", target_item_ids=[c.base_items[-1].item_id])
    keep = [IDS[0], IDS[2], IDS[4]]
    for replacements in ([], [IDS[1], IDS[3]], [IDS[7]]):
        output = ModelOutfits(outfits=[Proposal(garment_ids=keep + replacements)])
        with pytest.raises(AppError) as error:
            validate_proposals(output, c, intent)
        assert error.value.code == "INVALID_MODEL_OUTPUT"
    valid = ModelOutfits(outfits=[Proposal(garment_ids=keep + [IDS[1]])])
    assert validate_proposals(valid, c, intent).outfits == valid.outfits


def test_availability_counts_targets_and_excludes_every_item_already_used():
    c = context()
    for i in (0, 1):
        c.base_items.append(
            ItemSnapshot(item_id=uuid4(), garment_id=IDS[i], slot="top", source="wardrobe")
        )
    intent = Intent(scope="replace_items", target_item_ids=[i.item_id for i in c.base_items])
    assert not can_replace(c, intent)
    for i in (2, 3):
        c.candidates[i]["category"] = "top"
        assert can_replace(c, intent) == (i == 3)


def test_fake_replaces_many_identical_slots_with_distinct_items_without_enumeration(monkeypatch):
    c = context("normal")
    c.base_items = [
        ItemSnapshot(item_id=uuid4(), garment_id=uuid4(), slot="top", source="wardrobe")
        for _ in range(20)
    ]
    c.candidates = [{"id": str(uuid4()), "category": "top"} for _ in range(480)]
    intent = Intent(scope="replace_items", target_item_ids=[i.item_id for i in c.base_items])

    def unexpected_product(*args):
        pytest.fail("A replacement cannot enumerate 480**20 choices")

    monkeypatch.setattr("app.providers.outfit_fake.product", unexpected_product)
    raw = fake_outfits(c, intent)
    result = validate_proposals(raw, c, intent)
    assert len(result.outfits) == 1 and len(set(result.outfits[0].garment_ids)) == 20
    assert set(raw.model_dump(exclude_unset=True)) == {"outfits"}


@pytest.mark.parametrize("mode", ["avoid_recent", "less_worn"])
def test_replacement_avoids_recent_body_even_when_only_accessories_vary_first(mode):
    c = context(mode)
    c.base_items = [
        ItemSnapshot(item_id=uuid4(), garment_id=uuid4(), slot=slot, source="wardrobe")
        for slot in ("top", "shoes")
    ]
    c.base_items.append(
        ItemSnapshot(item_id=uuid4(), garment_id=IDS[2], slot="bottom", source="wardrobe")
    )
    intent = Intent(scope="replace_items", target_item_ids=[i.item_id for i in c.base_items[:2]])
    ids = validate_proposals(fake_outfits(c, intent), c, intent).outfits[0].garment_ids
    assert IDS[1] in ids and IDS[2] in ids and len(ids) == 3
    if mode == "less_worn":
        assert IDS[5] in ids


def test_malformed_candidate_is_not_an_empty_or_unbounded_success():
    good = {"garment_ids": [str(IDS[0])]}
    bad = {"garment_ids": ["not-a-uuid"]}
    result = ModelOutfits.from_response({"outfits": [bad, good]})
    assert [choice.garment_ids for choice in result.outfits] == [[IDS[0]]]
    for rows in [[bad], [bad, bad], [good] * 4]:
        with pytest.raises(ValidationError):
            ModelOutfits.from_response({"outfits": rows})
    with pytest.raises(ValidationError):
        ModelOutfits.from_response({"outfits": [bad, good], "unexpected": True})
    with pytest.raises(ValidationError):
        ModelOutfits.from_response({})
    assert not ModelOutfits.from_response({"outfits": []}).outfits
