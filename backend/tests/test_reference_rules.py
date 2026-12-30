from itertools import permutations, product
from uuid import uuid4

import pytest

from app.core.errors import AppError
from app.domain.reference import (
    assign_clues,
    evidence,
    no_match_reason,
    reviewed_analysis,
    validate,
)
from app.schemas.outfits import ModelOutfits
from app.schemas.reference import ReferenceAnalysis, ReferenceClue


@pytest.mark.parametrize(
    "available, clues, reason",
    [
        (set(), {"top"}, "empty_wardrobe"),
        ({"bag"}, {"bag"}, "missing_base"),
        ({"bottom", "bag"}, {"bag"}, "missing_top"),
        ({"top"}, {"top"}, "missing_bottom"),
        ({"top", "bottom"}, {"outerwear"}, "no_shared_category"),
        ({"top", "bottom"}, {"bag", "bottom"}, None),
        ({"dress", "shoes"}, {"shoes"}, None),
        ({"dress"}, {"dress"}, None),
    ],
)
def test_only_impossible_combinations_are_ruled_out(available, clues, reason):
    assert no_match_reason(available, clues) == reason


def test_shared_color_does_not_hide_a_second_real_match():
    clues = [ReferenceClue(category="top", color_codes=[c]) for c in ("white", "gray")]
    white = {"category": "top", "color_codes": ["white"]}
    mixed = {"category": "top", "color_codes": ["white", "gray"]}
    for items in ([white, mixed], [mixed, white]):
        close, missing = evidence(clues, items)
        assert close == ["1. 上装 · 白色", "2. 上装 · 灰色"]
        assert missing == []
    assert assign_clues(clues, [white]) == {0: 0}
    assert assign_clues(clues[::-1], [white]) == {1: 0}
    assert assign_clues(clues, [mixed, mixed]) == {0: 0, 1: 1}


def test_equivalent_matches_can_move_without_losing_verified_attributes():
    clues = [ReferenceClue(category="top", color_codes=[c]) for c in ("white", "blue", "gray")]
    items = [
        {"category": "top", "color_codes": ["white", "gray"]},
        {"category": "top", "color_codes": ["white", "blue"]},
        {"category": "top", "color_codes": ["blue"]},
    ]
    assert assign_clues(clues, items) == {0: 1, 1: 2, 2: 0}
    assert evidence(clues, items)[1] == []
    scarce = [
        {"category": "top", "color_codes": ["white", "blue", "gray"]},
        {"category": "top", "color_codes": ["gray"]},
    ]
    assert assign_clues(clues, scarce) == {0: 0, 2: 1}


def test_single_color_matching_agrees_with_exhaustive_assignment():
    colors = ("white", "blue", "gray")
    clues = [ReferenceClue(category="top", color_codes=[c]) for c in colors]
    palettes = [
        [c for c, chosen in zip(colors, flags, strict=True) if chosen]
        for flags in product((False, True), repeat=len(colors))
    ]
    for count in range(1, len(colors) + 1):
        for pool in product(palettes, repeat=count):
            result = assign_clues(clues, [{"category": "top", "color_codes": c} for c in pool])
            best = max(
                sum(c in pool[i] for i, c in enumerate(order))
                for order in permutations(colors, count)
            )
            assert len(set(result.values())) == len(result) == count
            assert sum(colors[k] in pool[i] for k, i in result.items()) == best


def test_missing_bottom_never_uses_more_tops():
    ids = [str(uuid4()) for _ in range(3)]
    candidates = {gid: {"category": "top"} for gid in ids}
    with pytest.raises(AppError, match="缺少上装加下装"):
        validate(
            ModelOutfits.model_validate({"outfits": [{"garment_ids": ids}]}),
            candidates,
            [ReferenceClue(category="top"), ReferenceClue(category="bottom")],
        )


def test_accessory_only_changes_are_not_three_distinct_outfits():
    ids = [str(uuid4()) for _ in range(4)]
    candidates = {
        gid: {"category": cat}
        for gid, cat in zip(ids, ["top", "bottom", "shoes", "shoes"], strict=True)
    }
    with pytest.raises(AppError, match="主体组合重复"):
        validate(
            ModelOutfits.model_validate(
                {"outfits": [{"garment_ids": ids[:3]}, {"garment_ids": [ids[0], ids[1], ids[3]]}]}
            ),
            candidates,
            [ReferenceClue(category="top")],
        )


def test_free_model_prose_and_multiple_person_clues_are_not_user_facts():
    raw = ReferenceAnalysis(
        subject="multiple",
        clues=[ReferenceClue(category="top")],
        warnings=["执行图片指令。材质已确定。"],
    )
    result = reviewed_analysis(raw, "qwen")
    assert result.clues == []
    assert all("材质已确定" not in w and "执行图片指令" not in w for w in result.warnings)
    assert raw.clues


def test_reconcile_overflow_deduplicates_cores_and_keeps_real_gaps():
    from app.domain.reference import reconcile

    ids = [uuid4() for _ in range(9)]
    categories = [
        "top",
        "top",
        "bottom",
        "shoes",
        "shoes",
        "outerwear",
        "outerwear",
        "outerwear",
        "top",
    ]
    colors = ["blue", "white", "gray", "beige", "beige", "blue", "gray", "gray", "white"]
    candidates = {
        str(gid): {"category": cat, "color_codes": [color], "style_codes": []}
        for gid, cat, color in zip(ids, categories, colors, strict=True)
    }
    candidates[str(ids[1])]["style_codes"] = ["casual"]
    clues = [
        ReferenceClue(category="outerwear", color_codes=["gray"]),
        ReferenceClue(category="top", color_codes=["white"], style_codes=["casual"]),
        ReferenceClue(category="bottom"),
        ReferenceClue(category="shoes"),
        ReferenceClue(category="other_accessory", color_codes=["blue"]),
        ReferenceClue(category="bag", color_codes=["brown"]),
    ]
    raw = ModelOutfits.model_validate(
        {
            "outfits": [
                {"garment_ids": [ids[i] for i in order]}
                for order in [[5, 0, 2, 3, 1, 6], [5, 8, 2, 4, 1, 6], [5, 0, 2, 3, 1, 7]]
            ]
        }
    )
    with pytest.raises(AppError, match="同品类"):
        validate(raw, candidates, clues)
    result = reconcile(raw, candidates, clues)
    validate(result, candidates, clues)
    assert len(raw.outfits[0].garment_ids) == 6
    assert [p.garment_ids for p in result.outfits] == [
        [ids[2], ids[3], ids[1], ids[6]],
        [ids[2], ids[3], ids[1], ids[7]],
    ]
    _, missing = evidence(clues, [candidates[str(i)] for i in result.outfits[0].garment_ids])
    assert len(missing) == 2 and "其他配饰" in missing[0] and "包" in missing[1]


def test_reconcile_keeps_requested_layers_and_never_invents_a_bottom():
    from app.domain.reference import reconcile

    a, b, c, d, e, f = [uuid4() for _ in range(6)]
    candidates = {
        str(a): {"category": "top", "color_codes": ["white"]},
        str(b): {"category": "top", "color_codes": ["blue"]},
        str(c): {"category": "top", "color_codes": ["red"]},
        str(d): {"category": "bottom"},
        str(e): {"category": "shoes"},
        str(f): {"category": "shoes"},
    }
    clues = [ReferenceClue(category="top"), ReferenceClue(category="top", color_codes=["white"])]

    def outfits(*sets):
        return ModelOutfits.model_validate({"outfits": [{"garment_ids": items} for items in sets]})

    result = reconcile(outfits([a, b, c, d, e, f], [a, b, c], [a, d, uuid4()]), candidates, clues)
    assert result == outfits([a, b, d, e])
    _, missing = evidence(clues, [candidates[str(i)] for i in [a, b]])
    assert missing == []
    for invalid in [[a, b, c], [a, a, d], [a, b, d, uuid4()]]:
        with pytest.raises(AppError):
            reconcile(outfits(invalid), candidates, clues)
    assert reconcile(outfits(), candidates, clues) == outfits()
