from datetime import date, datetime
from typing import Literal
from uuid import UUID

from pydantic import Field, JsonValue, field_validator

from app.schemas.common import Schema
from app.schemas.import_details import ImportDetails
from app.schemas.lifecycle import LifecycleProfile, actual_date
from app.schemas.organization import DecisionState


class Attributes(Schema):
    category: str | None = Field(default=None, max_length=40)
    name: str | None = Field(default=None, max_length=100)
    color_codes: list[str] = Field(default_factory=list, max_length=20)
    seasons: list[str] = Field(default_factory=list, max_length=4)
    occasion_codes: list[str] = Field(default_factory=list, max_length=20)
    style_codes: list[str] = Field(default_factory=list, max_length=20)
    material: str | None = Field(default=None, max_length=40)
    thickness: str | None = Field(default=None, max_length=40)
    warmth: str | None = Field(default=None, max_length=40)
    custom_tag_ids: list[UUID] = Field(default_factory=list, max_length=30)
    availability: Literal["available", "unavailable"] = "available"
    display_variant: Literal["original", "cutout"] = "original"


class ImportDraft(Attributes, ImportDetails):
    pass


class GarmentView(Attributes):
    lifecycle: LifecycleProfile
    ownership: Literal["owned", "retired"]
    subtype_id: UUID | None
    id: UUID
    image_asset_id: UUID
    is_demo: bool
    version: int
    created_at: datetime
    image_url: str
    has_cutout: bool


class ManualDecisionView(Schema):
    version: int
    state: DecisionState
    note: str


class GarmentDetailView(GarmentView):
    manual_decision: ManualDecisionView | None


class ManualDecisionEdit(Schema):
    expected_version: int = Field(ge=0)
    state: Literal["observe", "keep", "pending", "undecided"]
    note: str = Field(default="", max_length=500)


class WearEdit(Schema):
    state: Literal["available", "washing", "unavailable", "other", "repair"]
    after_repair: Literal["good", "worn", "damaged"] | None = None


class GarmentEdit(Schema):
    expected_version: int = Field(ge=1)
    changes: dict[str, JsonValue] = Field(default_factory=dict)
    details: dict[str, str | None] = Field(default_factory=dict)
    subtype_name: str | None = Field(default=None, min_length=1, max_length=40)
    wear: WearEdit | None = None
    decision: ManualDecisionEdit | None = None
    occurred_on: date
    reason: str = Field(default="", max_length=500)

    _date = field_validator("occurred_on")(actual_date)


class GarmentList(Schema):
    items: list[GarmentView]
    next_cursor: UUID | None


class AttributePatch(Schema):
    expected_version: int = Field(ge=1)
    changes: dict[str, JsonValue]


class RowPatch(AttributePatch):
    skip: bool = False


class TagInput(Schema):
    name: str = Field(min_length=1, max_length=40)


class TagPatch(TagInput):
    expected_version: int = Field(ge=1)


class TagView(Schema):
    id: UUID
    name: str
    version: int


class RowView(Schema):
    id: UUID
    row_number: int
    filename: str
    image_asset_id: UUID | None
    image_url: str | None
    has_cutout: bool
    draft: ImportDraft
    version: int
    touched_fields: list[str]
    validation_errors: list[str]
    processing_errors: dict[str, JsonValue]
    row_status: Literal["invalid", "ready", "confirmed", "skipped"]
    conversion_status: str
    analysis_status: str
    cutout_status: str
    analysis_notes: list[str]
    analysis_source: str | None
    confirmed_garment_id: UUID | None


class BatchView(Schema):
    id: UUID
    source: str
    parent_job_id: UUID
    job_status: str
    job_error: str | None
    rows: list[RowView]


class ImportAccepted(Schema):
    import_batch_id: UUID
    job_id: UUID
    status: str


class ConfirmRow(Schema):
    row_id: UUID
    expected_version: int = Field(ge=1)


class ConfirmInput(Schema):
    rows: list[ConfirmRow] = Field(min_length=1, max_length=100)


class ConfirmOutcome(Schema):
    row_id: UUID
    status: Literal["confirmed", "already_confirmed", "invalid", "version_conflict"]
    garment_id: UUID | None = None
    errors: list[str] = Field(default_factory=list)


class Confirmation(Schema):
    rows: list[ConfirmOutcome]


class StepRetry(Schema):
    step: Literal["conversion", "analysis", "cutout"]
