"""Local-only recovery of an explicitly selected, failed reference generation."""

from datetime import timedelta
from uuid import UUID, uuid4

from sqlalchemy import select

from app.core.errors import AppError
from app.core.maintenance import shared
from app.db.models import Job, utcnow
from app.db.outfits import ModelCall
from app.db.session import session_factory
from app.services.jobs import get_job
from app.services.operations import receipt, save_receipt
from app.services.reference.records import require
from app.services.reference.workflow import publish, resolve_output


def recover(failed_id: UUID, expected_version: int) -> UUID:
    """Reconcile the last receipt atomically. Never enqueue work or resend a model call."""
    operation, key = "reference-recover", str(failed_id)
    with shared(), session_factory().begin() as db:
        digest, previous = receipt(db, operation, key, {"expected_version": expected_version})
        if previous:
            return UUID(str(previous.response["job_id"]))
        source = get_job(db, failed_id, lock=True)
        if (
            source.kind != "reference_generate"
            or source.status != "failed"
            or (source.error or {}).get("code") != "INVALID_MODEL_OUTPUT"
        ):
            raise AppError("RECOVERY_UNAVAILABLE", "只能重新核对已收到的失败搭配")
        data = source.input_snapshot
        row = require(db, UUID(str(data["reference_id"])), lock=True)
        if (
            row.version != expected_version
            or row.current_job_id != source.id
            or row.owner_id != source.owner_id
            or not row.confirmed
            or not row.clues
            or row.clues != data["clues"]
        ):
            raise AppError("VERSION_CONFLICT", "参考记录已变化，保留当前内容")
        last = db.scalar(
            select(ModelCall)
            .where(ModelCall.job_id == failed_id, ModelCall.step == source.kind)
            .order_by(ModelCall.attempt.desc())
            .limit(1)
        )
        if not last or last.state != "received" or not last.response:
            raise AppError("RECOVERY_UNAVAILABLE", "没有可核对的搭配回执")
        output = resolve_output(last.response, data)
        if not output.outfits:
            raise AppError("RECOVERY_UNAVAILABLE", "没有可保留的搭配")
        job = Job(
            id=uuid4(),
            owner_id=row.owner_id,
            kind=source.kind,
            operation=operation,
            idempotency_key=key,
            request_hash=digest,
            retry_of_job_id=source.id,
            status="running",
            input_snapshot={
                **data,
                "recovered_attempt": last.attempt,
                "deadline": (utcnow() + timedelta(seconds=300)).isoformat(),
            },
        )
        db.add(job)
        db.flush()
        row.current_job_id = job.id
        row.version += 1
        publish(db, job, output=output)
        save_receipt(db, operation, key, digest, {"job_id": str(job.id)})
        return job.id
