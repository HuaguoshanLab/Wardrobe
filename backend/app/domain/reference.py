"""Evidence uses stored attributes only; unknowns are never visual matches."""

from collections import Counter
from typing import cast

from pydantic import JsonValue

from app.core.errors import AppError
from app.domain.taxonomy import TAXONOMY
from app.schemas.outfits import ModelOutfits, Proposal
from app.schemas.reference import NoMatchReason, ReferenceAnalysis, ReferenceClue


def no_match_reason(available: set[str], requested: set[str]) -> NoMatchReason | None:
    """Only hard requirements can rule out all combinations before a call."""
    if not available:
        return "empty_wardrobe"
    if "dress" not in available:
        if not {"top", "bottom"} & available:
            return "missing_base"
        if "top" not in available:
            return "missing_top"
        if "bottom" not in available:
            return "missing_bottom"
    if not requested & available:
        return "no_shared_category"
    return None


def reviewed_analysis(analysis: ReferenceAnalysis, mode: str) -> ReferenceAnalysis:
    """Only controlled visual fields leave the model boundary; prose is not evidence."""
    warnings = ["仅分析可见服饰。遮挡、未标注属性和实际叠穿效果需人工核对。"]
    clues = analysis.clues
    if analysis.subject != "single":
        clues = []
        warnings.insert(0, "主体不明确，未选取任何人的衣服。请裁剪图片或手工添加线索。")
    if mode == "fake":
        warnings.insert(0, "模拟分析，不代表图片真实内容。")
    return ReferenceAnalysis(subject=analysis.subject, clues=clues, warnings=warnings)


def match_score(clue: ReferenceClue, item: dict[str, JsonValue]) -> tuple[int, int]:
    """Prefer recorded colors, then styles. A tie preserves the model's order."""
    return (
        len(set(clue.color_codes).intersection(cast(list[str], item.get("color_codes") or []))),
        len(set(clue.style_codes).intersection(cast(list[str], item.get("style_codes") or []))),
    )


def assign_clues(clues: list[ReferenceClue], items: list[dict[str, JsonValue]]) -> dict[int, int]:
    """Reserve known matches first. One garment can satisfy only one clue."""
    scores = [
        {
            i: match_score(clue, item)
            for i, item in enumerate(items)
            if item.get("category") == clue.category
        }
        for clue in clues
    ]
    owner: dict[int, int] = {}

    def assign(index: int, seen: set[int], minimum: tuple[int, int]) -> bool:
        # A white-grey top may be the only grey match. Move the white clue to
        # another equally good top if possible. Each search visits an item once.
        options = scores[index]
        for i in sorted(options, key=lambda k: (options[k], k not in owner), reverse=True):
            if options[i] < minimum:
                break
            if i in seen:
                continue
            seen.add(i)
            previous = owner.get(i)
            if previous is None or assign(previous, seen, scores[previous][i]):
                owner[i] = index
                return True
        return False

    pending = sorted(
        range(len(clues)),
        key=lambda k: (len(clues[k].color_codes), len(clues[k].style_codes)),
        reverse=True,
    )
    # Reserve real matches for every clue before assigning category-only fallbacks.
    levels = {score for choices in scores for score in choices.values()}
    for minimum in sorted(levels, reverse=True):
        for index in pending.copy():
            if minimum in scores[index].values() and assign(index, set(), minimum):
                pending.remove(index)
    return {index: i for i, index in owner.items()}


def _trim(
    proposal: Proposal, candidates: dict[str, dict[str, JsonValue]], clues: list[ReferenceClue]
) -> Proposal:
    # Never remove an unknown ID to make an untrusted proposal appear valid.
    if len(set(proposal.garment_ids)) != len(proposal.garment_ids) or any(
        str(gid) not in candidates for gid in proposal.garment_ids
    ):
        return proposal
    items = [candidates[str(gid)] for gid in proposal.garment_ids]
    keep = set(assign_clues(clues, items).values())
    # Preserve one item per unrequested category, including any required outfit base.
    seen = {clue.category for clue in clues}
    for i, item in enumerate(items):
        category = str(item.get("category"))
        if category not in seen:
            keep.add(i)
            seen.add(category)
    return proposal.model_copy(
        update={"garment_ids": [g for i, g in enumerate(proposal.garment_ids) if i in keep]}
    )


def reconcile(
    output: ModelOutfits, candidates: dict[str, dict[str, JsonValue]], clues: list[ReferenceClue]
) -> ModelOutfits:
    """Keep the valid subset, including after trimming collapses two cores into one."""
    rejected: AppError | None = None
    accepted: list[Proposal] = []
    for proposal in output.outfits:
        trimmed = _trim(proposal, candidates, clues)
        try:
            validate(ModelOutfits(outfits=[*accepted, trimmed]), candidates, clues)
        except AppError as exc:
            if exc.code != "INVALID_MODEL_OUTPUT":
                raise
            rejected = exc
            continue
        accepted.append(trimmed)
    if rejected and not accepted:
        # Let the bounded correction path handle genuinely unusable responses.
        raise rejected
    return ModelOutfits(outfits=accepted)


def validate(
    output: ModelOutfits, candidates: dict[str, dict[str, JsonValue]], clues: list[ReferenceClue]
) -> None:
    seen: set[frozenset[str]] = set()
    seen_core: set[frozenset[str]] = set()
    requested = Counter(c.category for c in clues)
    for proposal in output.outfits:
        ids = list(map(str, proposal.garment_ids))
        signature = frozenset(ids)
        if len(signature) != len(ids) or not signature <= candidates.keys() or signature in seen:
            raise AppError("INVALID_MODEL_OUTPUT", "单品ID无效、重复或方案没有实际差异")
        seen.add(signature)
        counts = Counter(str(candidates[i].get("category")) for i in ids)
        blocker = no_match_reason(set(counts), set(requested))
        if blocker == "no_shared_category":
            raise AppError("INVALID_MODEL_OUTPUT", "方案与参考品类没有交集，应返回空方案")
        if blocker:
            raise AppError(
                "INVALID_MODEL_OUTPUT",
                "缺少上装加下装或连衣裙，不能将上装当下装；无可行组合时返回空方案",
            )
        if any(count > max(1, requested[category]) for category, count in counts.items()):
            raise AppError(
                "INVALID_MODEL_OUTPUT", "同品类单品超过参考线索所需数量，不能用多件上装填补下装缺项"
            )
        core = frozenset(
            i
            for i in ids
            if candidates[i].get("category") in {"top", "bottom", "dress", "outerwear"}
        )
        if core in seen_core:
            raise AppError("INVALID_MODEL_OUTPUT", "主体组合重复，不要仅更换配饰凑足三套")
        seen_core.add(core)
        if proposal.suggestions:
            raise AppError("INVALID_MODEL_OUTPUT", "缺项由后端核对，不能伪造衣橱单品")


def evidence(
    clues: list[ReferenceClue], items: list[dict[str, JsonValue]]
) -> tuple[list[str], list[str]]:
    close, missing = [], []
    assigned = assign_clues(clues, items)
    for index, clue in enumerate(clues):
        category = TAXONOMY["category"][clue.category]
        label = f"{index + 1}. {category}"
        if index not in assigned:
            missing.append(f"本方案缺少{category}。")
            continue
        chosen = items[assigned[index]]
        matched = [label]
        for field in ("color_codes", "style_codes"):
            wanted = getattr(clue, field)
            if not wanted:
                continue
            recorded = cast(list[str], chosen.get(field) or [])
            names = "、".join(TAXONOMY[field][v] for v in wanted)
            if set(wanted) <= set(recorded):
                matched.append(names)
            elif not recorded:
                field_name = "颜色" if field == "color_codes" else "风格"
                missing.append(f"{category}的{field_name}未知，无法核对{names}。")
            else:
                missing.append(f"{category}未完全匹配{names}。")
        close.append(" · ".join(matched))
    if any(c.layer != "unknown" for c in clues):
        missing.append("实际叠穿效果无法确认。")
    return close, missing
