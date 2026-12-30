from collections import Counter
from uuid import UUID

from pydantic import JsonValue

from app.core.errors import AppError
from app.domain.rotation import rank
from app.domain.taxonomy import TAXONOMY
from app.schemas.outfits import Intent, ModelOutfits, OutfitContext, Proposal, Suggestion


def target_constraints(context: OutfitContext, intent: Intent) -> tuple[set[UUID], set[UUID]]:
    items = {i.item_id: i for i in context.base_items}
    targets = set(intent.target_item_ids)
    locks = set(context.locked_garment_ids)
    if intent.scope == "replace_items":
        if not targets or not targets <= items.keys():
            raise AppError("INVALID_MODEL_OUTPUT", "替换目标不明确或不属于原方案")
        if any(items[i].garment_id in locks for i in targets):
            raise AppError("CONSTRAINT_CONFLICT", "目标单品已锁定，请先解锁")
        required = {
            i.garment_id for i in context.base_items if i.item_id not in targets and i.garment_id
        }
        excluded = {
            item.garment_id
            for key, item in items.items()
            if key in targets and item.garment_id is not None
        }
        return required | locks, excluded
    return locks, set()


def target_slots(context: OutfitContext, intent: Intent) -> Counter[str]:
    targets = set(intent.target_item_ids)
    return Counter(i.slot for i in context.base_items if i.item_id in targets)


def can_replace(context: OutfitContext, intent: Intent) -> bool:
    """A garment already in the outfit cannot fill a second position."""
    occupied = {i.garment_id for i in context.base_items} | set(context.locked_garment_ids)
    available = Counter(
        str(c["category"]) for c in context.candidates if UUID(str(c["id"])) not in occupied
    )
    return target_slots(context, intent) <= available


def _has_link(text: str) -> bool:
    return any(part in text.lower() for part in ("http://", "https://", "www."))


def _invalid_choice(
    proposal: Proposal,
    candidates: dict[UUID, dict[str, JsonValue]],
    required: set[UUID],
    excluded: set[UUID],
    replacements: Counter[str] | None,
) -> str | None:
    ids = set(proposal.garment_ids)
    if len(ids) != len(proposal.garment_ids) or not ids <= candidates.keys():
        return "模型返回了不存在、重复或不可用的单品"
    if not required <= ids or ids & excluded:
        return "模型改变了保持项或没有替换目标"
    if replacements is not None:
        added = Counter(str(candidates[g]["category"]) for g in ids - required)
        if added != replacements:
            return "局部替换必须按原品类逐件替换，不能删减或增加其他单品"
    if any(_has_link(s) for s in [proposal.reason, *proposal.unmet_requirements]):
        return "搭配输出不能包含购物链接"
    if any(
        s.category not in TAXONOMY["category"]
        or "http" in (s.description or "").lower()
        or "www." in (s.description or "").lower()
        for s in proposal.suggestions
    ):
        return "未拥有建议含非法品类或购物链接"
    return None


def validate_proposals(
    result: ModelOutfits, context: OutfitContext, intent: Intent | None
) -> ModelOutfits:
    if _has_link(result.message):
        raise AppError("INVALID_MODEL_OUTPUT", "搭配输出不能包含购物链接")
    candidates = {UUID(str(c["id"])): c for c in context.candidates}
    required, excluded = (
        target_constraints(context, intent) if intent else (set(context.locked_garment_ids), set())
    )
    if not required <= candidates.keys():
        raise AppError("CONSTRAINT_CONFLICT", "需保持的衣服已不可用，请处理锁定或替换范围")
    if intent and len(result.outfits) > 1:
        raise AppError("INVALID_MODEL_OUTPUT", "调整只能返回一套新方案")
    replacements = (
        target_slots(context, intent) if intent and intent.scope == "replace_items" else None
    )
    accepted: list[Proposal] = []
    seen: set[frozenset[UUID]] = set()
    rejected: str | None = None
    for proposal in result.outfits:
        issue = _invalid_choice(proposal, candidates, required, excluded, replacements)
        if issue:
            rejected = issue
            continue
        signature = frozenset(proposal.garment_ids)
        if signature in seen:
            continue
        seen.add(signature)
        # Raw text stays in ModelCall. Only verified choices cross the commit boundary.
        selected = {str(candidates[gid]["category"]) for gid in signature}
        suggestions = dict.fromkeys(
            s.category
            for s in proposal.suggestions
            if not replacements and s.category not in selected
        )
        accepted.append(
            Proposal(
                garment_ids=proposal.garment_ids,
                aesthetic_codes=proposal.aesthetic_codes,
                suggestions=[Suggestion(category=category) for category in suggestions],
            )
        )
    if rejected and not accepted:
        raise AppError("INVALID_MODEL_OUTPUT", rejected)
    return ModelOutfits(outfits=rank(accepted, context, intent, candidates))
