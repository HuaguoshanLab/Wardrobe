"""衣橱列表与位置计数共用筛选范围，在分页前按单品实际状态筛选。"""

from uuid import UUID

from sqlalchemy import ColumnElement, func

from app.db.wardrobe import Garment
from app.schemas.wardrobe import WearState


def catalog_filters(
    q: str = "",
    category: str | None = None,
    season: str | None = None,
    occasion: str | None = None,
    availability: str | None = None,
    tag_id: UUID | None = None,
    ownership: str = "owned",
    *,
    wear_state: WearState | None = None,
    exclude_demo: bool = False,
) -> list[ColumnElement[bool]]:
    conditions: list[ColumnElement[bool]] = [Garment.deleted_at.is_(None)]
    if exclude_demo:
        conditions.append(Garment.is_demo.is_(False))
    if ownership != "all":
        conditions.append(Garment.ownership == ownership)
    if wear_state:
        # 已退出优先于历史可用性。可穿时不根据遗留原因推断待洗或维修。
        if ownership != "owned":
            conditions.append(Garment.ownership == "owned")
        available = func.coalesce(Garment.attributes["availability"].astext, "available")
        reason = Garment.lifecycle["unavailable_reason"].astext
        conditions.append(
            available == ("available" if wear_state == "available" else "unavailable")
        )
        if wear_state in ("washing", "repair"):
            conditions.append(reason == wear_state)
        elif wear_state == "unavailable":
            conditions.append(func.coalesce(reason, "").not_in(("washing", "repair")))
    for key, value in [("category", category), ("availability", availability)]:
        if value:
            conditions.append(Garment.attributes[key].astext == value)
    for key, value in [
        ("seasons", season),
        ("occasion_codes", occasion),
        ("custom_tag_ids", str(tag_id) if tag_id else None),
    ]:
        if value:
            conditions.append(Garment.attributes[key].contains([value]))
    if term := q.strip()[:100]:
        conditions.append(Garment.attributes["name"].astext.icontains(term, autoescape=True))
    return conditions
