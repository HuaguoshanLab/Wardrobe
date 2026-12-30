import json
from unittest.mock import patch

import httpx
import pytest
import respx

from app.core.config import Settings
from app.core.errors import AppError
from app.providers.qwen import invoke

SETTINGS = Settings(
    provider_mode="qwen",
    qwen_base_url="https://example.aliyuncs.com/compatible-mode/v1",
    qwen_api_key="test-secret",
)
URL = SETTINGS.qwen_base_url + "/chat/completions"


@respx.mock
def test_qwen_json_request_and_response():
    route = respx.post(URL).mock(
        return_value=httpx.Response(
            200, json={"choices": [{"message": {"content": '{"outfits":[],"message":"没有匹配"}'}}]}
        )
    )
    with patch("app.providers.qwen.get_settings", return_value=SETTINGS):
        assert invoke({"test": "data"}, "outfits", 10)["message"] == "没有匹配"
    body = json.loads(route.calls.last.request.content)
    assert body["model"] == "qwen3-vl-plus"
    assert body["response_format"] == {"type": "json_object"}
    assert body["enable_thinking"] is False
    schema = json.loads(body["messages"][0]["content"].split("\nJSON schema: ")[1])
    choices = schema["$defs"]["Suggestion"]["properties"]["category"]["enum"]
    assert {"top", "bottom", "shoes"} <= set(choices)
    assert not {"上装", "配色优化", "替代方案"} & set(choices)
    assert "test-secret" not in route.calls.last.request.url.path


@respx.mock
def test_intent_only_receives_current_positions_and_their_identifying_features():
    route = respx.post(URL).mock(
        return_value=httpx.Response(
            200,
            json={"choices": [{"message": {"content": '{"scope":"clarify"}'}}]},
        )
    )
    base = {
        "item_id": "position",
        "slot": "top",
        "source": "wardrobe",
        "garment_id": "not-a-target",
        "image_url": "/api/private",
        "attributes": {"name": "短袖", "material": "cotton", "price": "100"},
    }
    data = {
        "message": "换掉棉质的",
        "context": {
            "base_items": [base],
            "candidates": [{"id": "unrelated"}],
            "rotation": {"garment_days": {"unrelated": 4}},
            "city": {"name": "北京"},
        },
    }
    with patch("app.providers.qwen.get_settings", return_value=SETTINGS):
        assert invoke(data, "intent", 10)["scope"] == "clarify"
    system, request = json.loads(route.calls.last.request.content)["messages"]
    assert "replace_items" in system["content"] and "outfits" not in system["content"]
    assert json.loads(request["content"]) == {
        "message": "换掉棉质的",
        "context": {
            "base_items": [
                {
                    "item_id": "position",
                    "slot": "top",
                    "source": "wardrobe",
                    "attributes": {"name": "短袖", "material": "cotton"},
                }
            ]
        },
    }
    assert data["context"]["base_items"][0]["garment_id"] == "not-a-target"


@respx.mock
@pytest.mark.parametrize(
    "failure,code",
    [
        (401, "MODEL_UNAVAILABLE"),
        (429, "MODEL_UNAVAILABLE"),
        (503, "MODEL_UNAVAILABLE"),
        ("timeout", "CALL_RESULT_UNKNOWN"),
        ("invalid", "INVALID_MODEL_OUTPUT"),
    ],
)
def test_qwen_no_blind_http_retries(failure, code):
    route = respx.post(URL)
    if failure == "timeout":
        route.mock(side_effect=httpx.ReadTimeout("secret should not escape"))
    elif failure == "invalid":
        route.mock(return_value=httpx.Response(200, json={"choices": []}))
    else:
        route.mock(return_value=httpx.Response(failure))
    with patch("app.providers.qwen.get_settings", return_value=SETTINGS):
        with pytest.raises(AppError) as exc:
            invoke({}, "outfits", 10)
    assert exc.value.code == code
    assert route.call_count == 1
    assert "test-secret" not in exc.value.message
