from typing import TypedDict
from uuid import UUID

from langgraph.checkpoint.base import BaseCheckpointSaver
from langgraph.graph import END, START, StateGraph
from langgraph.graph.state import CompiledStateGraph
from pydantic import ValidationError

from app.core.errors import AppError
from app.db.session import session_factory
from app.domain.outfits import can_replace, target_constraints, validate_proposals
from app.jobs.queue import check_lease
from app.observability.runtime import current, observation, step
from app.schemas.outfits import Intent, ModelOutfits, OutfitContext
from app.services.jobs import get_job
from app.services.model_calls import check_pending_calls
from app.services.outfits.calls import model_call
from app.services.outfits.commit import commit_result
from app.services.outfits.context import prepare_context


class OutfitState(TypedDict):
    job_id: str
    lease_token: str


@step("outfit.prepare")
def prepare(state: OutfitState) -> dict[str, str]:
    prepare_context(UUID(state["job_id"]), UUID(state["lease_token"]))
    return {}


@step("outfit.generate")
def generate(state: OutfitState) -> dict[str, str]:
    job_id, token = UUID(state["job_id"]), UUID(state["lease_token"])
    with session_factory()() as db:
        job = get_job(db, job_id)
        if job.status == "succeeded" or job.provider_response is not None:
            current().update(fields={"reused": True})
            return {}
        context = OutfitContext.model_validate(job.input_snapshot["context"])
        current().update(fields={"candidate_count": len(context.candidates)})
        data = job.input_snapshot
        kind = job.kind
    intent: Intent | None = None
    if kind == "outfit_adjust":
        if data["scope"] == "chat":
            try:
                intent = Intent.model_validate(model_call(job_id, token, "intent", 0, context))
            except ValidationError as exc:
                raise AppError("INVALID_MODEL_OUTPUT", "模型返回了非法调整操作") from exc
            if intent.scope == "rebuild_unlocked" and not any(
                w in str(data.get("message")) for w in ["重搭", "重新搭配", "全套", "rebuild"]
            ):
                intent = Intent(
                    scope="clarify", question="是否要重搭全部未锁定单品？如只换某件，请明确目标。"
                )
        else:
            intent = Intent.model_validate(
                {"scope": data["scope"], "target_item_ids": data.get("target_item_ids", [])}
            )
        if intent.scope != "clarify":
            required, _ = target_constraints(context, intent)
            if not required <= {UUID(str(c["id"])) for c in context.candidates}:
                raise AppError("CONSTRAINT_CONFLICT", "需要保持的衣服已不可用，请调整目标范围")
    if (
        not context.candidates
        or (intent and intent.scope == "clarify")
        or (intent and intent.scope == "replace_items" and not can_replace(context, intent))
    ):
        output = ModelOutfits(outfits=[])
    else:
        correction = ""
        for attempt in range(2):
            try:
                raw = model_call(job_id, token, "outfits", attempt, context, intent, correction)
                with observation("outfit.validate", fields={"attempt": attempt}):
                    choices = (
                        ModelOutfits.model_validate(raw)
                        if intent
                        else ModelOutfits.from_response(raw)
                    )
                    output = validate_proposals(choices, context, intent)
                break
            except (ValidationError, AppError) as exc:
                if isinstance(exc, AppError) and exc.code != "INVALID_MODEL_OUTPUT":
                    raise
                if attempt == 1:
                    raise AppError(
                        "INVALID_MODEL_OUTPUT", "模型结果仍违反约束，已停止；请调整条件后重试"
                    ) from exc
                correction = (
                    f"上次结果未通过校验：{exc.message}。请修正该问题，仍须遵守全部约束。"
                    if isinstance(exc, AppError)
                    else "上次 JSON 未通过 schema 校验，请按字段类型、必填项与数量限制修正。"
                )
    with session_factory().begin() as db:
        job = get_job(db, job_id, lock=True)
        check_lease(job, token)
        if not output.outfits:
            check_pending_calls(db, job_id)
        job.provider_response = {
            "output": output.model_dump(mode="json", exclude_unset=True),
            "intent": intent.model_dump(mode="json") if intent else None,
        }
    return {}


@step("outfit.commit")
def commit(state: OutfitState) -> dict[str, str]:
    commit_result(UUID(state["job_id"]), UUID(state["lease_token"]))
    return {}


def build_outfit_graph(
    saver: BaseCheckpointSaver[str], *, pause: bool = False
) -> CompiledStateGraph[OutfitState, None, OutfitState, OutfitState]:
    graph = StateGraph(OutfitState)
    graph.add_node("prepare", prepare)
    graph.add_node("generate", generate)
    graph.add_node("commit", commit)
    graph.add_edge(START, "prepare")
    graph.add_edge("prepare", "generate")
    graph.add_edge("generate", "commit")
    graph.add_edge("commit", END)
    return graph.compile(checkpointer=saver, interrupt_before=["commit"] if pause else None)
