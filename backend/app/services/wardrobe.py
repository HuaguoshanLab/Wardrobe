import unicodedata
from collections.abc import Collection
from typing import Literal, cast
from uuid import UUID
from zoneinfo import ZoneInfo

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.db.models import utcnow
from app.db.session import session_factory
from app.db.wardrobe import Garment, MediaAsset, Tag
from app.domain.taxonomy import attribute_errors
from app.schemas.lifecycle import LifecycleProfile
from app.schemas.wardrobe import Attributes, GarmentView
from app.services.garment_state import check_subtype, record, state
from app.services.operations import owner_id


def require_asset(value: MediaAsset | None) -> MediaAsset:
    if value is None:
        raise AppError("NOT_FOUND", "图片不存在", 404)
    return value


def asset(db: Session, media_id: UUID) -> MediaAsset:
    return require_asset(db.get(MediaAsset, media_id))


def image_url(media: MediaAsset, variant: str = "original") -> str | None:
    if not media.display_key:
        return None
    selected = "cutout" if variant == "cutout" and media.cutout_key else "original"
    return f"/api/v1/media/{media.id}?variant={selected}"


def existing_tag_ids(db: Session, ids: Collection[UUID]) -> set[UUID]:
    if not ids:
        return set()
    return set(db.scalars(select(Tag.id).where(Tag.id.in_(ids))))


def validate_attributes(attributes: Attributes, media: MediaAsset, tag_ids: set[UUID]) -> list[str]:
    errors = attribute_errors(attributes.model_dump())
    if not media.display_key:
        errors.append("图片未成功转换")
    if attributes.display_variant == "cutout" and not media.cutout_key:
        errors.append("去背景图尚不可用")
    if not tag_ids.issuperset(attributes.custom_tag_ids):
        errors.append("部分自定义标签不存在")
    return errors


def garment_view(garment: Garment) -> GarmentView:
    media = require_asset(garment.image_asset)
    attrs = Attributes.model_validate(garment.attributes)
    return GarmentView(
        **attrs.model_dump(),
        lifecycle=LifecycleProfile.model_validate(garment.lifecycle),
        ownership=cast(Literal["owned", "retired"], garment.ownership),
        subtype_id=garment.subtype_id,
        id=garment.id,
        image_asset_id=media.id,
        is_demo=garment.is_demo,
        version=garment.version,
        created_at=garment.created_at,
        image_url=image_url(media, attrs.display_variant) or "",
        has_cutout=bool(media.cutout_key),
    )


def find_garment(db: Session, garment_id: UUID, *, lock: bool = False) -> Garment:
    query = select(Garment).where(Garment.id == garment_id, Garment.deleted_at.is_(None))
    if lock:
        query = query.with_for_update()
    garment = db.scalar(query)
    if garment is None:
        raise AppError("NOT_FOUND", "衣服不存在或已删除", 404)
    return garment


def patch_garment(garment_id: UUID, version: int, changes: dict[str, object]) -> GarmentView:
    with session_factory().begin() as db:
        return patch_garment_in(db, garment_id, version, changes)


def edited_attributes(db: Session, garment: Garment, changes: dict[str, object]) -> Attributes:
    attrs = Attributes.model_validate({**garment.attributes, **changes})
    errors = validate_attributes(
        attrs, require_asset(garment.image_asset), existing_tag_ids(db, attrs.custom_tag_ids)
    )
    if errors:
        raise AppError("VALIDATION_ERROR", "；".join(errors), 422)
    return attrs


def patch_garment_in(
    db: Session, garment_id: UUID, version: int, changes: dict[str, object]
) -> GarmentView:
    garment = find_garment(db, garment_id, lock=True)
    if garment.version != version:
        raise AppError("VERSION_CONFLICT", "衣服已更新，请重新读取后编辑")
    attrs = edited_attributes(db, garment, changes)
    check_subtype(db, garment.subtype_id, attrs.category, retained=True)
    before = state(garment)
    if "availability" in changes:
        garment.lifecycle = {**garment.lifecycle, "unavailable_reason": None}
    garment.attributes, garment.version = attrs.model_dump(mode="json"), garment.version + 1
    if "availability" in changes:
        record(
            db,
            garment,
            "availability",
            before,
            utcnow().astimezone(ZoneInfo("Asia/Shanghai")).date(),
        )
    db.flush()
    return garment_view(garment)


def delete_garment(garment_id: UUID, version: int) -> None:
    with session_factory().begin() as db:
        garment = find_garment(db, garment_id, lock=True)
        if garment.version != version:
            raise AppError("VERSION_CONFLICT", "衣服已更新，请刷新")
        garment.deleted_at, garment.version = utcnow(), garment.version + 1


def get_or_create_tag(db: Session, name: str) -> Tag:
    from sqlalchemy.dialects.postgresql import insert

    name = unicodedata.normalize("NFKC", name).strip()
    if not name or len(name) > 40:
        raise AppError("INVALID_TAG", "标签需为 1–40 个字符", 422)
    normalized = name.casefold()
    db.execute(
        insert(Tag)
        .values(owner_id=owner_id(db), name=name, normalized_name=normalized)
        .on_conflict_do_nothing(index_elements=["normalized_name"])
    )
    tag = db.scalar(select(Tag).where(Tag.normalized_name == normalized))
    assert tag is not None
    return tag
