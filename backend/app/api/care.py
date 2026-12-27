from typing import Annotated

from fastapi import APIRouter, Header, Request

from app.core.errors import request_id
from app.schemas.care import CareBatch, CareResult
from app.schemas.common import Envelope
from app.services import care

OperationKey = Annotated[str, Header(alias="Idempotency-Key", min_length=1, max_length=128)]

router = APIRouter(prefix="/wardrobe/care", tags=["care"])


@router.post("/actions", response_model=Envelope[CareResult])
def execute(request: Request, payload: CareBatch, key: OperationKey) -> Envelope[CareResult]:
    return Envelope(data=care.execute(payload, key), request_id=request_id(request))
