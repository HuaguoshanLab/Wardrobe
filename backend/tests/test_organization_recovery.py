"""W3 migration and backup are verified against the dedicated test database only."""

import importlib.util
from pathlib import Path
from uuid import UUID, uuid4

import pytest
from alembic.migration import MigrationContext
from alembic.operations import Operations
from sqlalchemy import select, text
from test_backups import confirm, controls, export, validate  # noqa: F401
from test_lifecycle import act
from test_outfits import client, wardrobe  # noqa: F401

from app.backup import control, database, workflow
from app.db.inventory import InventoryDemand, InventoryPlan
from app.db.organization import OrganizationDecision, SupplyLink, SupplyPlan, SupplySource
from app.db.session import get_engine, session_factory

pytestmark = [pytest.mark.integration, pytest.mark.usefixtures("wardrobe")]


def test_w3_full_restore_sources_partial_links_decisions_and_events(wardrobe):  # noqa: F811
    gid = wardrobe[0]
    demand_id, plan_id = uuid4(), uuid4()
    snapshot = {"name": "历史衣服"}
    with session_factory().begin() as db:
        db.add(InventoryPlan(season="spring"))
        db.add(SupplyPlan(id=plan_id, name="历史添置", quantity=2))
        db.flush()
        db.add(InventoryDemand(id=demand_id, season="spring", position=0, spec={"category": "top"}))
        db.flush()
        db.add(SupplySource(plan_id=plan_id, demand_id=demand_id, snapshot=snapshot))
        db.add(SupplyLink(plan_id=plan_id, garment_id=gid, snapshot=snapshot))
        db.add(
            OrganizationDecision(
                garment_id=gid, reason_key="manual", reason="历史决定", state="keep", note="纪念"
            )
        )
    assert act(wardrobe[1], "retire", {"exit_reason": "sold"}).status_code == 200
    _, path = export()
    staged = validate(path)
    assert staged.status == "ready", staged.message
    with session_factory().begin() as db:
        db.scalar(
            select(OrganizationDecision).where(OrganizationDecision.state == "keep")
        ).note = "changed"
    workflow.process(confirm(staged))
    assert control.require(staged.restore_id).status == "succeeded"
    with session_factory()() as db:
        assert db.get(SupplyPlan, plan_id).quantity == 2
        assert db.get(SupplySource, (plan_id, demand_id)).snapshot == snapshot
        assert db.get(SupplyLink, (plan_id, gid)).snapshot == snapshot
        assert db.scalar(select(OrganizationDecision)).note == "纪念"
    assert client.get(f"/api/v1/supply-plans/{plan_id}").status_code == 404
    data_file = path.parent / "w3-roundtrip.json"
    database.export_data(data_file)
    data = database.load_data(data_file)
    for table in ["supply_plans", "supply_sources", "supply_links", "organization_decisions"]:
        assert data[f"public.{table}"]
    assert any(r["action"] == "retire" for r in data["public.garment_events"])


def test_migration_only_adds_tables_and_preserves_w2_sources(wardrobe):  # noqa: F811
    spec = importlib.util.spec_from_file_location(
        "w3_migration", Path("migrations/versions/0009_organization.py")
    )
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    with get_engine().connect() as connection:
        tx = connection.begin()
        try:
            connection.execute(text("CREATE SCHEMA organization_upgrade_probe"))
            connection.execute(text("SET LOCAL search_path TO organization_upgrade_probe"))
            for name in ["garments", "inventory_demands"]:
                connection.execute(text(f"CREATE TABLE {name} (id uuid PRIMARY KEY, data jsonb)"))
                connection.execute(
                    text(f"INSERT INTO {name} VALUES (:id, CAST(:data AS jsonb))"),
                    {"id": UUID(str(wardrobe[0])), "data": '{"unknown":null}'},
                )
            before = connection.execute(text("SELECT * FROM garments")).all()
            with Operations.context(MigrationContext.configure(connection)):
                module.upgrade()
            assert connection.execute(text("SELECT * FROM garments")).all() == before
            assert connection.execute(text("SELECT * FROM inventory_demands")).all() == before
            for name in [
                "supply_plans",
                "supply_sources",
                "supply_links",
                "organization_decisions",
            ]:
                assert connection.scalar(text(f"SELECT count(*) FROM {name}")) == 0
        finally:
            tx.rollback()
