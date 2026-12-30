"""Resolve initial facts only on explicit confirmation; preview never creates subtypes."""

from uuid import UUID, uuid4

from sqlalchemy import select, tuple_
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.db.lifecycle import GarmentSubtype
from app.schemas.import_details import ImportDetails
from app.schemas.lifecycle import LifecycleProfile
from app.schemas.wardrobe import Attributes, ImportDraft


def attributes(draft: ImportDraft) -> Attributes:
    return Attributes.model_validate(draft.model_dump(include=set(Attributes.model_fields)))


def profile(draft: ImportDraft) -> LifecycleProfile:
    fields = set(ImportDetails.model_fields) - {"subtype_name"}
    return LifecycleProfile.model_validate(draft.model_dump(include=fields))


def inactive_subtypes(db: Session, drafts: list[ImportDraft]) -> set[tuple[str, str]]:
    keys = {(d.category, d.subtype_name) for d in drafts if d.category and d.subtype_name}
    if not keys:
        return set()
    rows = db.execute(
        select(GarmentSubtype.category, GarmentSubtype.name).where(
            tuple_(GarmentSubtype.category, GarmentSubtype.name).in_(keys),
            GarmentSubtype.active.is_(False),
        )
    )
    return {(category, name) for category, name in rows}


def resolve_subtype(db: Session, draft: ImportDraft) -> UUID | None:
    if not draft.subtype_name:
        return None
    # ON CONFLICT serializes concurrent confirmations of the same new subtype.
    db.execute(
        insert(GarmentSubtype)
        .values(
            id=uuid4(), category=draft.category, name=draft.subtype_name, active=True, version=1
        )
        .on_conflict_do_nothing(index_elements=["category", "name"])
    )
    row = db.scalar(
        select(GarmentSubtype)
        .where(GarmentSubtype.category == draft.category, GarmentSubtype.name == draft.subtype_name)
        .with_for_update(read=True)
    )
    assert row
    if not row.active:
        raise AppError("INACTIVE_SUBTYPE", "子类已停用，请清空或选择启用的子类", 422)
    return row.id
