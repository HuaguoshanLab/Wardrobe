"""Read model receipts consistently across outfit, reference and travel tasks."""

from uuid import UUID

from pydantic import JsonValue
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.db.outfits import ModelCall


def saved_response(
    db: Session, job_id: UUID, step: str, attempt: int
) -> dict[str, JsonValue] | None:
    call = db.get(ModelCall, (job_id, step, attempt))
    if call is None:
        return None
    if call.response is not None:
        return call.response
    if call.state == "invalid":
        raise AppError("INVALID_MODEL_OUTPUT", "模型响应格式无效")
    raise AppError("CALL_RESULT_UNKNOWN", "已发送调用结果未知，不自动重发")


def check_pending_calls(db: Session, job_id: UUID) -> None:
    """An early inventory decision cannot supersede an older in-flight attempt."""
    pending = db.scalar(
        select(ModelCall.step).where(ModelCall.job_id == job_id, ModelCall.state == "sent").limit(1)
    )
    if pending is not None:
        raise AppError("CALL_RESULT_UNKNOWN", "已发送调用结果未知，不自动重发")
