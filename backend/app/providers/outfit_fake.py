from collections.abc import Iterator
from itertools import combinations, islice, product
from uuid import UUID

from app.domain.outfits import target_constraints, target_slots
from app.domain.rotation import BODY_SLOTS, score
from app.schemas.outfits import Intent, ModelOutfits, OutfitContext, Proposal, Suggestion


def fake_intent(context: OutfitContext, message: str) -> Intent:
    if any(word in message for word in ["重搭", "重新搭配", "全套"]):
        return Intent(scope="rebuild_unlocked")
    aliases = {
        "裤": "bottom",
        "上衣": "top",
        "外套": "outerwear",
        "鞋": "shoes",
        "裙": "dress",
        "包": "bag",
    }
    categories = {v for k, v in aliases.items() if k in message}
    targets = [i.item_id for i in context.base_items if i.slot in categories]
    if ("换" in message or "替换" in message) and len(categories) == 1 and len(targets) == 1:
        return Intent(scope="replace_items", target_item_ids=targets)
    return Intent(scope="clarify", question="请明确要替换哪件单品，或选择“重搭未锁定部分”。")


def _replacement(
    context: OutfitContext, intent: Intent, groups: dict[str, list[UUID]], required: set[UUID]
) -> list[UUID] | None:
    slots = target_slots(context, intent)
    if any(len(groups.get(slot, [])) < count for slot, count in slots.items()):
        return None
    mode, stats = context.requirements.rotation_mode, context.rotation
    if stats and mode == "less_worn":
        days = stats.garment_days
        for slot in slots:
            groups[slot].sort(key=lambda gid: days.get(str(gid), 0))
    # Vary the body before accessories. After N different bodies, at most N
    # recorded outfits can still be repeats. Never build the Cartesian product.
    order = sorted(slots, key=lambda slot: slot in BODY_SLOTS)

    def choices(index: int, ids: list[UUID]) -> Iterator[list[UUID]]:
        if index == len(order):
            yield ids
            return
        slot = order[index]
        for picked in combinations(groups[slot], slots[slot]):
            yield from choices(index + 1, [*ids, *picked])

    limit = len(stats.combinations) + 1 if stats and mode == "avoid_recent" else 1
    first = None
    for ids in islice(choices(0, sorted(required)), limit):
        if first is None:
            first = ids
        if limit == 1 or not score(ids, context, intent)[0]:
            return ids
    return first


def fake_outfits(context: OutfitContext, intent: Intent | None) -> ModelOutfits:
    required, excluded = (
        target_constraints(context, intent) if intent else (set(context.locked_garment_ids), set())
    )
    groups: dict[str, list[UUID]] = {}
    candidates = {UUID(str(c["id"])): c for c in context.candidates}
    for gid, c in candidates.items():
        if gid not in excluded and gid not in required:
            groups.setdefault(str(c["category"]), []).append(gid)
    combinations: list[list[UUID]] = []
    if intent and intent.scope == "replace_items":
        replacement = _replacement(context, intent, groups, required)
        if replacement:
            combinations.append(replacement)
    else:
        occupied = {str(candidates[g]["category"]) for g in required if g in candidates}
        structures = (
            [["dress"], ["top", "bottom"]]
            if not occupied & {"top", "bottom", "dress"}
            else [([] if "dress" in occupied else ["top", "bottom"])]
        )
        for structure in structures:
            if structure == ["dress"] and not groups.get("dress"):
                continue
            slots = [
                s for s in structure + ["shoes", "outerwear"] if s not in occupied and groups.get(s)
            ]
            for values in product(*(groups[s][:3] for s in slots)):
                ids = list(required) + list(values)
                if ids:
                    combinations.append(ids)
                if len(combinations) >= 6:
                    break
        if not combinations and candidates:
            combinations = [list(required) or [next(iter(candidates))]]
    combinations.sort(key=lambda ids: score(ids, context, intent))
    outfits = []
    for ids in combinations:
        if len(set(ids)) != len(ids):
            continue
        outfits.append(
            Proposal(
                garment_ids=ids,
                suggestions=[Suggestion(category="shoes")]
                if not any(candidates[i]["category"] == "shoes" for i in ids)
                else [],
            )
        )
        if len(outfits) == (1 if intent else 3):
            break
    return ModelOutfits(outfits=outfits)
