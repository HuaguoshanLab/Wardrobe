from datetime import timedelta
from unittest.mock import patch
from uuid import UUID, uuid4

import pytest
from sqlalchemy import func, select
from test_outfits import client, current, generate, headers, session
from test_outfits import wardrobe as wardrobe

from app.agent.checkpoints import checkpointer
from app.agent.outfits import build_outfit_graph
from app.agent.outfits import generate as generate_node
from app.core.errors import AppError
from app.db.models import Job, utcnow
from app.db.outfits import ModelCall, OutfitRevision
from app.db.session import session_factory
from app.db.wardrobe import Garment
from app.jobs.queue import claim
from app.jobs.worker import run_job
from app.schemas.outfits import ModelOutfits, Proposal
from app.services.outfits.context import prepare_context

pytestmark = pytest.mark.integration


def enqueue(s):
    response = client.post(
        f"/api/v1/outfit-sessions/{s['id']}/generate",
        headers=headers(),
        json={"expected_version": s["version"]},
    )
    assert response.status_code == 202, response.text
    return claim()


def test_invalid_ids_exhaust_one_repair_without_committing(wardrobe):
    s, _ = generate(session())
    original = s["selected_revision_id"]
    job_id, token = enqueue(s)
    invalid = ModelOutfits(message="bad", outfits=[Proposal(garment_ids=[uuid4()], reason="bad")])
    with patch("app.services.outfits.calls.fake_outfits", return_value=invalid) as provider:
        run_job(job_id, token)
        assert provider.call_count == 2
    job = client.get(f"/api/v1/jobs/{job_id}").json()["data"]
    assert job["status"] == "failed" and job["error"]["code"] == "INVALID_MODEL_OUTPUT"
    assert current()["selected_revision_id"] == original


def test_large_condition_report_survives_commit_and_readback(wardrobe):
    tag = client.post("/api/v1/tags", json={"name": "出行"}).json()["data"]
    with session_factory().begin() as db:
        for index, gid in enumerate(wardrobe):
            garment = db.get(Garment, gid)
            garment.attributes = {**garment.attributes, "name": f"衣服{index}"}
    s = session()
    response = client.patch(
        f"/api/v1/outfit-sessions/{s['id']}",
        headers=headers(),
        json={
            "expected_version": s["version"],
            "requirements": {
                **s["requirements"],
                "occasion_codes": ["daily"],
                "style_codes": ["casual"],
                "season_codes": ["spring"],
                "custom_tag_ids": [tag["id"]],
            },
        },
    )
    assert response.status_code == 200, response.text
    choice = ModelOutfits(outfits=[Proposal(garment_ids=wardrobe)])
    with patch("app.services.outfits.calls.fake_outfits", return_value=choice) as provider:
        saved, job = generate(response.json()["data"])
    provider.assert_called_once()
    revision = saved["revisions"][0]
    notes = revision["unmet_requirements"]
    assert len(notes) == 25
    assert job["result"]["outcome"] == "partial"
    assert job["result"]["unmet_requirements"] == notes
    assert current()["revisions"][0] == revision
    assert client.get("/api/v1/outfit-revisions/" + revision["id"]).json()["data"] == revision


@pytest.mark.parametrize("unknown", [False, True])
def test_unavailable_replacement_does_not_call_model_or_discard_old_outfit(wardrobe, unknown):
    from test_weather import CITY

    from app.services.profile import profile

    before, _ = generate(session())
    before = client.patch(
        f"/api/v1/outfit-sessions/{before['id']}",
        headers=headers(),
        json={"expected_version": before["version"], "requirements": {}},
    ).json()["data"]
    with session_factory().begin() as db:
        profile(db).city = CITY.model_dump(mode="json")
    base = before["revisions"][0]
    target = next(i for i in base["items"] if i["slot"] == "shoes")
    payload = {
        "expected_version": before["version"],
        "base_revision_id": base["id"],
        "scope": "replace_items",
        "target_item_ids": [target["item_id"]],
    }
    url = f"/api/v1/outfit-sessions/{before['id']}/adjust"
    key = headers()
    accepted = client.post(url, headers=key, json=payload)
    assert accepted.status_code == 202
    job_id, token = claim()
    if unknown:
        with session_factory().begin() as db:
            db.add(ModelCall(job_id=job_id, step="outfits", attempt=0, state="sent"))
    with (
        patch("app.services.outfits.context.get_weather") as weather,
        patch("app.agent.outfits.model_call") as provider,
    ):
        run_job(job_id, token)
        weather.assert_not_called()
        provider.assert_not_called()
    assert client.post(url, headers=key, json=payload).json()["data"] == accepted.json()["data"]
    job = client.get(f"/api/v1/jobs/{job_id}").json()["data"]
    if unknown:
        assert job["status"] == "interrupted"
        assert job["error"]["code"] == "CALL_RESULT_UNKNOWN"
    else:
        assert job["status"] == "succeeded"
        assert job["result"]["outcome"] == "no_match"
        assert job["result"]["revision_ids"] == []
        assert "保留原搭配" in job["result"]["unmet_requirements"][0]
    assert current()["selected_revision_id"] == base["id"]
    assert current()["revisions"] == before["revisions"]
    with session_factory()() as db:
        calls = list(db.scalars(select(ModelCall.state).where(ModelCall.job_id == job_id)))
        assert calls == (["sent"] if unknown else [])


def test_mixed_batch_commits_good_choice_once_without_correction(wardrobe):
    good = [wardrobe[i] for i in (0, 2, 4)]
    raw = {
        "outfits": [
            {"garment_ids": ["broken"]},
            {"garment_ids": [str(uuid4())]},
            {"garment_ids": list(map(str, good)), "suggestions": [{"category": "bag"}]},
        ]
    }
    with patch("app.agent.outfits.model_call", return_value=raw) as provider:
        saved, job = generate(session())
    provider.assert_called_once()
    assert len(job["result"]["revision_ids"]) == 1
    items = saved["revisions"][0]["items"]
    assert [UUID(i["garment_id"]) for i in items if i["source"] == "wardrobe"] == good
    assert items[-1]["source"] == "suggestion" and items[-1]["slot"] == "bag"
    assert "未拥有" in items[-1]["description"]


def test_response_unknown_is_not_replayed_and_explicit_retry_is_new_job(wardrobe):
    job_id, token = enqueue(session())
    with patch(
        "app.services.outfits.calls.fake_outfits",
        side_effect=AppError("CALL_RESULT_UNKNOWN", "unknown"),
    ) as provider:
        run_job(job_id, token)
        run_job(job_id, token)
        assert provider.call_count == 1
    assert client.get(f"/api/v1/jobs/{job_id}").json()["data"]["status"] == "interrupted"
    key = headers()
    retry = client.post(f"/api/v1/jobs/{job_id}/retry", headers=key)
    assert retry.status_code == 202, retry.text
    assert (
        client.post(f"/api/v1/jobs/{job_id}/retry", headers=key).json()["data"]
        == retry.json()["data"]
    )
    assert retry.json()["data"]["job_id"] != str(job_id)
    run_job(*claim())
    assert (
        client.get("/api/v1/jobs/" + retry.json()["data"]["job_id"]).json()["data"]["status"]
        == "succeeded"
    )


def test_garment_change_before_commit_rejects_all_results(wardrobe):
    s = session()
    job_id, token = enqueue(s)
    config = {"configurable": {"thread_id": "outfit:" + s["id"]}}
    with checkpointer() as saver:
        build_outfit_graph(saver, pause=True).invoke(
            {"job_id": str(job_id), "lease_token": str(token)}, config
        )
    with session_factory().begin() as db:
        job = db.get(Job, job_id)
        gid = UUID(job.provider_response["output"]["outfits"][0]["garment_ids"][0])
        garment = db.get(Garment, gid)
        garment.version += 1
        garment.attributes = {**garment.attributes, "availability": "unavailable"}
    run_job(job_id, token)
    assert (
        client.get(f"/api/v1/jobs/{job_id}").json()["data"]["error"]["code"]
        == "CONSTRAINT_CONFLICT"
    )
    assert current()["revisions"] == []


def test_unavailable_excluded_preferences_refreshed_and_sse_read_only(wardrobe):
    s = session()
    with session_factory().begin() as db:
        garment = db.get(Garment, wardrobe[0])
        garment.attributes = {**garment.attributes, "availability": "unavailable"}
    pref = client.get("/api/v1/profile/preferences").json()["data"]
    client.patch(
        "/api/v1/profile/preferences",
        headers=headers(),
        json={"expected_version": pref["version"], "preferences": {"style_codes": ["classic"]}},
    )
    s, job = generate(s)
    assert all(str(wardrobe[0]) != i["garment_id"] for r in s["revisions"] for i in r["items"])
    assert s["revisions"][0]["request_snapshot"]["preferences"]["style_codes"] == ["classic"]
    response = client.get(f"/api/v1/jobs/{job['id']}/events")
    assert (
        response.status_code == 200
        and "revision_ids" in response.text
        and "succeeded" in response.text
    )
    response = client.get(f"/api/v1/jobs/{job['id']}/events?after_seq={job['last_seq']}")
    assert response.status_code == 200 and response.text == ""
    before = current()
    client.post(f"/api/v1/jobs/{job['id']}/cancel")
    assert current() == before


def test_deadline_does_not_call_model(wardrobe):
    job_id, token = enqueue(session())
    prepare_context(job_id, token)
    with session_factory().begin() as db:
        job = db.get(Job, job_id)
        context = {
            **job.input_snapshot["context"],
            "deadline": (utcnow() - timedelta(seconds=1)).isoformat(),
        }
        job.input_snapshot = {**job.input_snapshot, "context": context}
    with pytest.raises(AppError) as failure:
        generate_node({"job_id": str(job_id), "lease_token": str(token)})
    assert failure.value.code == "BUDGET_EXCEEDED"
    with session_factory()() as db:
        assert db.scalar(select(func.count()).select_from(ModelCall)) == 0


def test_missing_weather_is_actionable_and_does_not_call_model(wardrobe):
    s = client.post("/api/v1/outfit-sessions", headers=headers(), json={}).json()["data"]
    location = client.get("/api/v1/profile/location").json()["data"]
    client.patch(
        "/api/v1/profile/location",
        headers=headers(),
        json={"expected_version": location["version"], "city": None},
    )
    job_id, token = enqueue(s)
    run_job(job_id, token)
    job = client.get(f"/api/v1/jobs/{job_id}").json()["data"]
    assert job["error"]["code"] == "WEATHER_REQUIRED"
    assert current()["requirements"] == s["requirements"]
    with session_factory()() as db:
        assert db.scalar(select(func.count()).select_from(ModelCall)) == 0


def test_business_commit_survives_failure_to_save_final_checkpoint(wardrobe):
    s = session()
    job_id, token = enqueue(s)
    config = {"configurable": {"thread_id": "outfit:" + s["id"]}}
    with checkpointer() as saver:
        original_put = saver.put

        def put(*args, **kwargs):
            with session_factory()() as db:
                if db.get(Job, job_id).status == "succeeded":
                    raise RuntimeError("injected checkpoint failure after business commit")
            return original_put(*args, **kwargs)

        with patch.object(saver, "put", side_effect=put):
            with pytest.raises(RuntimeError, match="injected checkpoint"):
                build_outfit_graph(saver).invoke(
                    {"job_id": str(job_id), "lease_token": str(token)}, config
                )
    with session_factory()() as db:
        result = db.get(Job, job_id).result
        calls = db.scalar(select(func.count()).select_from(ModelCall))
        count = db.scalar(select(func.count()).select_from(OutfitRevision))
    with checkpointer() as saver:
        build_outfit_graph(saver).invoke(None, config)
    with session_factory()() as db:
        assert db.get(Job, job_id).result == result
        assert db.scalar(select(func.count()).select_from(ModelCall)) == calls
        assert db.scalar(select(func.count()).select_from(OutfitRevision)) == count


def test_stale_automatic_weather_never_reaches_model(wardrobe):
    from zoneinfo import ZoneInfo

    from test_weather import CITY

    from app.schemas.weather import WeatherReading, WeatherResult
    from app.services.profile import profile

    s = client.post("/api/v1/outfit-sessions", headers=headers(), json={}).json()["data"]
    with session_factory().begin() as db:
        profile(db).city = CITY.model_dump(mode="json")
    reading = WeatherReading(
        kind="current",
        city=CITY,
        fetched_at=utcnow() - timedelta(hours=1),
        valid_for=utcnow().astimezone(ZoneInfo("Asia/Shanghai")).date(),
        expires_at=utcnow() - timedelta(minutes=45),
        temperature_c=0,
        condition="雪",
        stale=True,
        attribution=[],
    )
    job_id, token = enqueue(s)
    with patch(
        "app.services.outfits.context.get_weather",
        return_value=WeatherResult(city=CITY, current=reading),
    ):
        run_job(job_id, token)
    assert (
        client.get(f"/api/v1/jobs/{job_id}").json()["data"]["error"]["code"] == "WEATHER_REQUIRED"
    )
    with session_factory()() as db:
        assert db.scalar(select(func.count()).select_from(ModelCall)) == 0


def test_repair_receives_specific_suggestion_failure_without_raw_output(wardrobe):
    job_id, token = enqueue(session())
    prepare_context(job_id, token)
    valid = {
        "outfits": [
            {
                "garment_ids": list(map(str, wardrobe[:1] + wardrobe[2:3] + wardrobe[4:5])),
                "reason": "按记录组合",
            }
        ],
        "message": "组合",
    }
    invalid = {
        "outfits": [
            {
                **valid["outfits"][0],
                "suggestions": [
                    {"category": "配色优化", "description": "任意模型文本不应进入错误指令"}
                ],
            }
        ],
        "message": "组合",
    }
    with patch("app.agent.outfits.model_call", side_effect=[invalid, valid]) as provider:
        run_job(job_id, token)
    assert provider.call_count == 2
    correction = provider.call_args_list[1].args[-1]
    assert "未拥有建议含非法品类或购物链接" in correction
    assert "任意模型文本" not in correction
    job = client.get(f"/api/v1/jobs/{job_id}").json()["data"]
    assert job["status"] == "succeeded"
