"""One explicit, versioned save from the single-item editor."""

from typing import Literal
from uuid import UUID

from pydantic import JsonValue, ValidationError
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.db.organization import OrganizationDecision
from app.db.session import session_factory
from app.db.wardrobe import Garment
from app.schemas.lifecycle import LifecycleInput, SubtypeInput
from app.schemas.organization import DecisionInput
from app.schemas.wardrobe import (
    Attributes,
    GarmentDetailView,
    GarmentEdit,
    ManualDecisionView,
)
from app.services.garment_state import check_subtype
from app.services.lifecycle import apply_action, get_or_create_subtype
from app.services.operations import receipt, save_receipt
from app.services.organization_decisions import decide_in, sync_lifecycle
from app.services.wardrobe import edited_attributes, find_garment, garment_view

# Wear changes have a typed field so they cannot bypass repair completion.
EDITABLE = Attributes.model_fields.keys() - {"availability", "display_variant"}
GROUPS: dict[Literal["profile", "condition", "storage"], set[str]] = {
    "profile": {"source", "acquired_on", "price", "notes", "subtype_id"},
    "condition": {"condition", "fit"},
    "storage": {"storage", "location"},
}


def detail_view(db: Session, garment: Garment) -> GarmentDetailView:
    # The lifecycle summary can come from a different inventory reason. Never
    # substitute that reason's note or version for the user's manual decision.
    row = db.scalar(
        select(OrganizationDecision).where(
            OrganizationDecision.garment_id == garment.id,
            OrganizationDecision.reason_key == "manual",
        )
    )
    return GarmentDetailView(
        **garment_view(garment).model_dump(),
        manual_decision=ManualDecisionView.model_validate(row) if row else None,
    )


def apply_wear(db: Session, garment: Garment, payload: GarmentEdit) -> None:
    wear = payload.wear
    if not wear:
        return
    repairing = (
        garment.attributes.get("availability") == "unavailable"
        and garment.lifecycle.get("unavailable_reason") == "repair"
    )
    if garment.is_demo and wear.state in {"washing", "repair"}:
        raise AppError("INVALID_GARMENT", "示例单品不参与洗衣或维修", 422)
    action: Literal["availability", "repair_start", "repair_complete"] = "availability"
    changes: dict[str, JsonValue] = {}
    if wear.state == "repair":
        if repairing:
            raise AppError("INVALID_ACTION", "已经在维修中", 422)
        action = "repair_start"
    else:
        changes["availability"] = "available" if wear.state == "available" else "unavailable"
        changes["unavailable_reason"] = wear.state if wear.state in {"washing", "other"} else None
        if repairing:
            if not wear.after_repair:
                raise AppError("INVALID_ACTION", "请确认维修后的状况", 422)
            action = "repair_complete"
            changes["condition"] = wear.after_repair
    if wear.after_repair and action != "repair_complete":
        raise AppError("INVALID_ACTION", "当前不是完成维修操作", 422)
    if action != "availability" and "condition" in payload.details:
        raise AppError("INVALID_ACTION", "请在维修操作中确认衣物状况", 422)
    apply_action(
        db,
        garment.id,
        LifecycleInput(
            expected_version=garment.version,
            action=action,
            changes=changes,
            occurred_on=payload.occurred_on,
            reason=payload.reason,
        ),
        sync_decisions=False,
    )
    if action != "availability":
        # The user's explicit manual decision below must check the version they read.
        # Other reasons keep the normal repair workflow.
        sync_lifecycle(db, garment, action, skip_manual=payload.decision is not None)


def save_edit(garment_id: UUID, payload: GarmentEdit, key: str) -> GarmentDetailView:
    op = f"garment-edit:{garment_id}"
    with session_factory().begin() as db:
        # Preserve receipts for in-flight edits created before the wear field existed.
        request = payload.model_dump(mode="json")
        if payload.wear is None:
            del request["wear"]
        digest, previous = receipt(db, op, key, request)
        if previous:
            return GarmentDetailView.model_validate(previous.response)
        garment = find_garment(db, garment_id, lock=True)
        if garment.version != payload.expected_version:
            raise AppError("VERSION_CONFLICT", "单品已更新，请核对最新资料")
        if not (
            payload.changes
            or payload.details
            or payload.subtype_name
            or payload.decision
            or payload.wear
        ):
            raise AppError("EMPTY_EDIT", "没有需要保存的修改", 422)
        if payload.changes.keys() - EDITABLE or payload.details.keys() - set.union(
            *GROUPS.values()
        ):
            raise AppError("INVALID_ACTION", "这些字段不能在编辑单品时修改", 422)
        if payload.subtype_name and "subtype_id" in payload.details:
            raise AppError("INVALID_SUBTYPE", "请选择已有子类或填写新子类", 422)

        details = dict(payload.details)
        if payload.changes:
            try:
                attrs = edited_attributes(db, garment, dict(payload.changes))
            except ValidationError as exc:
                raise AppError("VALIDATION_ERROR", "请检查单品名称、品类与属性", 422) from exc
            # When both fields change, the profile event below validates the
            # chosen subtype against the new category, in this same transaction.
            if "subtype_id" not in details and not payload.subtype_name:
                check_subtype(db, garment.subtype_id, attrs.category, retained=True)
            garment.attributes = attrs.model_dump(mode="json")
            garment.version += 1

        if payload.subtype_name:
            category = garment.attributes.get("category")
            if not isinstance(category, str) or not category:
                raise AppError("INVALID_SUBTYPE", "请先选择品类", 422)
            subtype = get_or_create_subtype(
                db, SubtypeInput(category=category, name=payload.subtype_name)
            )
            details["subtype_id"] = str(subtype.id)

        for action, fields in GROUPS.items():
            values: dict[str, JsonValue] = {k: v for k, v in details.items() if k in fields}
            if values:
                apply_action(
                    db,
                    garment_id,
                    LifecycleInput(
                        action=action,
                        expected_version=garment.version,
                        occurred_on=payload.occurred_on,
                        reason=payload.reason,
                        changes=values,
                    ),
                )
        apply_wear(db, garment, payload)
        if payload.decision:
            decide_in(
                db,
                garment_id,
                DecisionInput(
                    garment_version=garment.version,
                    reason_key="manual",
                    **payload.decision.model_dump(),
                ),
            )
        db.flush()
        result = detail_view(db, garment)
        save_receipt(db, op, key, digest, result.model_dump(mode="json"))
        return result
