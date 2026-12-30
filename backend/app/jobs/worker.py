import logging
import signal
import threading
from types import FrameType
from uuid import UUID

from sqlalchemy import select

from app.agent.checkpoints import checkpointer
from app.agent.diagnostic import DiagnosticState, build_graph
from app.agent.outfits import OutfitState, build_outfit_graph
from app.core.config import get_settings
from app.core.errors import AppError
from app.core.maintenance import shared
from app.db.models import Job
from app.db.session import session_factory
from app.jobs.imports import execute_import
from app.jobs.queue import claim, complete, heartbeat, sweep
from app.jobs.telemetry import trace_job
from app.observability.runtime import shutdown as shutdown_observability
from app.schemas.jobs import DiagnosticResult

log = logging.getLogger(__name__)


@trace_job
def run_job(job_id: UUID, token: UUID) -> None:
    stop = threading.Event()

    def keep_alive() -> None:
        while not stop.wait(get_settings().lease_seconds / 3):
            try:
                if not heartbeat(job_id, token):
                    return
            except Exception:
                log.error("Heartbeat failed for job %s", job_id)
                return

    thread = threading.Thread(target=keep_alive, daemon=True)
    thread.start()
    try:
        # The worker only claims business jobs. Read routing data once without
        # loading potentially large candidate snapshots or backup control files.
        with session_factory()() as db:
            kind, status, session_id = db.execute(
                select(Job.kind, Job.status, Job.input_snapshot["session_id"].astext).where(
                    Job.id == job_id
                )
            ).one()
        if status == "succeeded":
            return
        if kind in {"reference_analyze", "reference_generate"}:
            from app.services.reference.workflow import run as run_reference

            run_reference(job_id, token)
            return
        if kind == "travel_generate":
            from app.services.travel.workflow import run

            run(job_id, token)
            return
        if kind in {"outfit_generate", "outfit_adjust"}:
            if not session_id:
                raise AppError("EXECUTION_FAILED", "搭配任务缺少会话")
            with checkpointer() as saver:
                outfit_graph = build_outfit_graph(saver)
                outfit_state: OutfitState = {"job_id": str(job_id), "lease_token": str(token)}
                outfit_graph.invoke(
                    outfit_state,
                    {"configurable": {"thread_id": f"outfit:{session_id}"}, "recursion_limit": 12},
                )
            return
        if kind != "diagnostic":
            import_result = execute_import(job_id, token)
            if import_result.get("interrupted_rows"):
                complete(
                    job_id,
                    token,
                    import_result,
                    error={
                        "code": "CALL_RESULT_UNKNOWN",
                        "message": "部分识别请求结果未知，可继续人工审核；显式重试可能再次计费",
                    },
                )
            else:
                complete(job_id, token, import_result)
            return
        with checkpointer() as saver:
            graph = build_graph(saver)
            state: DiagnosticState = {
                "job_id": str(job_id),
                "lease_token": str(token),
                "prepared": False,
                "message": "",
            }
            result = graph.invoke(
                state,
                {"configurable": {"thread_id": f"diagnostic:{job_id}"}, "recursion_limit": 12},
            )
            complete(job_id, token, DiagnosticResult(message=result["message"]).model_dump())
    except AppError as exc:
        complete(job_id, token, error={"code": exc.code, "message": exc.message})
    except Exception:
        log.error("Worker execution failed for job %s", job_id)
        complete(job_id, token, error={"code": "EXECUTION_FAILED", "message": "任务执行失败"})
    finally:
        stop.set()
        thread.join(timeout=2)


def main() -> None:
    logging.basicConfig(level=logging.INFO)
    stop = threading.Event()

    def shutdown(signum: int, frame: FrameType | None) -> None:
        stop.set()

    signal.signal(signal.SIGTERM, shutdown)
    signal.signal(signal.SIGINT, shutdown)
    while not stop.is_set():
        try:
            with shared():
                sweep()
                item = claim()
                if item:
                    run_job(*item)
            if not item:
                stop.wait(get_settings().poll_seconds)
        except AppError as exc:
            if exc.code != "MAINTENANCE_MODE":
                log.error("Worker error: %s", exc.code)
            stop.wait(get_settings().poll_seconds)
        except Exception:
            log.error("Worker database unavailable; retrying poll without rerunning a claimed job")
            stop.wait(2)
    shutdown_observability()


if __name__ == "__main__":
    main()
