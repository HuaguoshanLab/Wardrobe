"""Hard travel constraints and factual packing assessment, independent of model prose."""

from collections import Counter

from pydantic import JsonValue

from app.core.errors import AppError
from app.schemas.travel import MAX_DAY_ITEMS, ModelTravel, TravelInput

# Shoes, bags, outerwear and accessories may be reused even when base clothing may not.
BASE_CATEGORIES = {"top", "bottom", "dress"}
DAY_OPTIONS = (("top", "bottom", "shoes"), ("dress", "shoes"))


def _complete(categories: set[str]) -> bool:
    return any(categories.issuperset(option) for option in DAY_OPTIONS)


def check_inventory(
    payload: TravelInput,
    candidates: dict[str, dict[str, JsonValue]],
    preserved: dict[str, list[str]],
) -> None:
    """Reject only trips that cannot satisfy the existing hard rules."""
    reserved: set[str] = set()
    for ids in preserved.values():
        if not set(ids) <= candidates.keys() or not _complete(
            {str(candidates[gid]["category"]) for gid in ids}
        ):
            raise AppError(
                "CONSTRAINT_CONFLICT", "其他日期的单品已变化，请恢复单品或重新生成整段行程"
            )
        reserved.update(ids)
    if not candidates:
        raise AppError("INSUFFICIENT_WARDROBE", "没有可用衣服，请先录入衣橱")
    counts = Counter(str(item["category"]) for item in candidates.values())
    if not counts["shoes"]:
        raise AppError("INSUFFICIENT_WARDROBE", "还缺一双可穿的鞋")
    if not counts["dress"] and not (counts["top"] and counts["bottom"]):
        missing = "下装" if counts["top"] else "上装" if counts["bottom"] else "上下装"
        raise AppError("INSUFFICIENT_WARDROBE", f"还缺可穿的{missing}或连衣裙")
    remaining = len(payload.days) - len(preserved)
    if not payload.allow_repeat:
        # One dress or one pair of separates covers one day. Footwear can be reused.
        for gid in reserved:
            category = str(candidates[gid]["category"])
            if category in BASE_CATEGORIES:
                counts[category] -= 1
        capacity = counts["dress"] + min(counts["top"], counts["bottom"])
        if capacity < remaining:
            raise AppError(
                "TRAVEL_REPEAT_LIMIT",
                f"还需安排 {remaining} 天，不重复穿只够 {capacity} 天",
            )
    if remaining == 1:
        # All outstanding must-bring items have to fit on this one editable day.
        required = set(map(str, payload.required_garment_ids)) - reserved
        covered = {str(candidates[gid]["category"]) for gid in required}
        extra = min(
            len(set(option) - covered)
            for option in DAY_OPTIONS
            if all(counts[category] for category in option)
        )
        if len(required) + extra > MAX_DAY_ITEMS:
            raise AppError(
                "CONSTRAINT_CONFLICT",
                f"加上每天必需的衣物会超过 {MAX_DAY_ITEMS} 件，请减少必带单品",
            )


def validate_plan(
    payload: TravelInput,
    proposal: ModelTravel,
    candidates: dict[str, dict[str, JsonValue]],
    preserved: dict[str, list[str]],
) -> list[str]:
    if [d.date for d in proposal.days] != [d.date for d in payload.days]:
        raise AppError("INVALID_MODEL_OUTPUT", "每日方案日期必须完整、有序且不重复")
    used: Counter[str] = Counter()
    for day in proposal.days:
        ids = list(map(str, day.garment_ids))
        if len(ids) != len(set(ids)) or not set(ids) <= candidates.keys():
            raise AppError("INVALID_MODEL_OUTPUT", "方案包含重复或无效单品")
        if str(day.date) in preserved and ids != preserved[str(day.date)]:
            raise AppError("INVALID_MODEL_OUTPUT", "调整不能改变其他日期的单品")
        if not _complete({str(candidates[gid]["category"]) for gid in ids}):
            raise AppError(
                "INVALID_MODEL_OUTPUT", "每天需要上装加下装或裙装，以及鞋；衣橱不足时无法完成行程"
            )
        used.update(ids)
    if not set(map(str, payload.required_garment_ids)) <= used.keys():
        raise AppError("INVALID_MODEL_OUTPUT", "方案遗漏必带单品")
    if not payload.allow_repeat and any(
        count > 1 and candidates[gid]["category"] in BASE_CATEGORIES for gid, count in used.items()
    ):
        raise AppError("INVALID_MODEL_OUTPUT", "关闭重复穿后，上装、下装和裙装不得跨日重复")
    warnings = []
    if len(used) > payload.target_count:
        warnings.append(
            f"实际需要 {len(used)} 件，超过期望 {payload.target_count} 件；未为凑数量删减每日搭配。"
        )
    if any(
        count > 1 and candidates[gid]["category"] in BASE_CATEGORIES for gid, count in used.items()
    ):
        warnings.append("含重复穿着的上装、下装或裙装，请按逐日安排自行确认清洁条件。")
    return warnings
