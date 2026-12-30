"""Display hints derived from saved facts, never written back to the source snapshots."""

from typing import TYPE_CHECKING

from pydantic import ValidationError

from app.domain.taxonomy import TAXONOMY
from app.schemas.common import Schema
from app.schemas.reference import ReferenceClue

if TYPE_CHECKING:
    from app.schemas.outfits import RevisionView
    from app.schemas.travel import TravelRevisionView


class Guidance(Schema):
    summary: str
    attention: list[str]


def _join(values: list[str]) -> str:
    if len(values) < 2:
        return "".join(values)
    return "、".join(values[:-1]) + "和" + values[-1]


def _reference(view: "RevisionView") -> Guidance:
    from app.domain.reference import assign_clues

    raw = view.request_snapshot.get("reference_clues")
    empty = Guidance(summary="", attention=[])
    if not isinstance(raw, list) or not 1 <= len(raw) <= 12:
        return empty
    try:
        clues = [ReferenceClue.model_validate(clue) for clue in raw]
    except ValidationError:
        return empty
    items = [item.attributes for item in view.items if item.source == "wardrobe"]
    matches = assign_clues(clues, items)
    similar, omitted = [], []
    matched = {clues[i].category for i in matches}
    for index, clue in enumerate(clues):
        category = TAXONOMY["category"][clue.category]
        if index not in matches:
            omitted.append(f"另一件{category}" if clue.category in matched else category)
            continue
        actual = items[matches[index]].get("color_codes")
        if (
            isinstance(actual, list)
            and clue.color_codes
            and all(code in actual for code in clue.color_codes)
        ):
            color = "、".join(TAXONOMY["color_codes"][code] for code in clue.color_codes)
            similar.append(color + category)
    parts = []
    if similar:
        parts.append(f"保留了{_join(similar[:2])}的配色")
    if not similar and not omitted and matches:
        categories = list(dict.fromkeys(TAXONOMY["category"][c.category] for c in clues))
        if len(categories) > 1:
            parts.append(f"参考了{_join(categories[:2])}的组合")
    if omitted:
        parts.append(f"这套未搭配{_join(list(dict.fromkeys(omitted)))}")
    return Guidance(summary="，".join(parts) + "。" if parts else "", attention=[])


def outfit_guidance(view: "RevisionView") -> Guidance:
    if "reference_clues" in view.request_snapshot:
        return _reference(view)
    if view.source == "manual" or not view.unmet_requirements:
        return Guidance(summary="", attention=[])
    owned = [i for i in view.items if i.source == "wardrobe"]
    slots = {i.slot for i in owned}
    attention = []
    if "dress" not in slots and not {"top", "bottom"} <= slots:
        attention.append("这套还没配齐上下装。")
    if "shoes" not in slots:
        attention.append("还需要配一双鞋。")
    if any(not i.attributes.get("warmth") for i in owned):
        attention.append("部分单品保暖程度未知，出门前留意气温。")
    requirements = view.request_snapshot.get("requirements")
    if isinstance(requirements, dict):
        for key, label in (("occasion_codes", "场合"), ("custom_tag_ids", "标签")):
            wanted = requirements.get(key)
            if not isinstance(wanted, list) or not wanted:
                continue
            if any(
                isinstance(actual := i.attributes.get(key), list)
                and actual
                and not any(code in actual for code in wanted)
                for i in owned
            ):
                attention.append(f"部分单品与所选{label}不符。")
    return Guidance(summary="", attention=attention)


def travel_guidance(view: "TravelRevisionView") -> Guidance:
    counts: dict[str, int] = {}
    base: set[str] = set()
    for day in view.days:
        for item in day.items:
            if not item.garment_id:
                continue
            key = str(item.garment_id)
            counts[key] = counts.get(key, 0) + 1
            if item.slot in {"top", "bottom", "dress"}:
                base.add(key)
    extra = len(counts) - view.request.target_count
    repeats = sum(counts[key] > 1 for key in base)
    summary = f"比预计多带 {extra} 件。" if extra > 0 else ""
    attention = []
    unknown = [
        day.date.strftime("%m/%d") for day in view.days if day.weather.get("source") == "unknown"
    ]
    if unknown:
        when = "行程" if len(unknown) == len(view.days) else _join(unknown) + " "
        attention.append(f"{when}天气未知，出发前留意预报。")
    if repeats:
        attention.append(f"{repeats} 件衣物会重复穿，记得安排换洗。")
    return Guidance(summary=summary, attention=attention)
