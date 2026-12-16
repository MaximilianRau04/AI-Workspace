"""Tests for generation params, inline code attachments, image generation tool, and compare mode."""

import llm
import rag
import tools


def test_generation_params_config_and_reset(admin_client, tmp_path, monkeypatch):
    monkeypatch.setattr(llm, "CONFIG_FILE", str(tmp_path / "model_config.json"))

    resp = admin_client.post(
        "/config/model",
        json={"temperature": 0.4, "top_p": 0.9, "max_tokens": 2048},
    )
    assert resp.status_code == 200
    m = admin_client.get("/config").json()["model"]
    assert m["temperature"] == 0.4
    assert m["top_p"] == 0.9
    assert m["max_tokens"] == 2048

    # Explicitly resetting temperature back to null preserves top_p/max_tokens.
    assert admin_client.post("/config/model", json={"temperature": None}).status_code == 200
    m2 = admin_client.get("/config").json()["model"]
    assert m2["temperature"] is None
    assert m2["top_p"] == 0.9

    assert admin_client.post("/config/model", json={"temperature": 3.0}).status_code == 422
    assert admin_client.post("/config/model", json={"top_p": 0.0}).status_code == 422


def test_openai_reasoning_model_uses_max_completion_tokens():
    params = llm.resolve_generation_params(
        {"temperature": 0.2, "max_tokens": 1000}, temperature=0.7
    )
    assert params == {"temperature": 0.7, "top_p": None, "max_tokens": 1000}

    # Assistant images are omitted when sending conversation history back to OpenAI/Anthropic.
    msgs = [
        {"role": "user", "parts": ["draw"], "images": ["data:image/png;base64,U"]},
        {"role": "model", "parts": ["done"], "images": ["data:image/png;base64,A"]},
    ]
    oai = llm._to_openai_messages(msgs)
    assert isinstance(oai[0]["content"], list)
    assert oai[1]["content"] == "done"

    ant = llm._to_anthropic_messages(msgs)
    assert isinstance(ant[0]["content"], list)
    assert ant[1]["content"] == "done"


def test_inline_text_attachments_injected_and_persisted(authed_client, monkeypatch):
    seen = []

    def fake_stream(messages, system_prompt, **kwargs):
        seen.append(messages)
        yield "Looks good."

    monkeypatch.setattr(llm, "stream_chat", fake_stream)
    monkeypatch.setattr(llm, "generate_text", lambda p: "Code review")
    monkeypatch.setattr(rag, "retrieve", lambda *a, **k: "")

    chat_id = authed_client.post("/chats").json()["id"]
    resp = authed_client.post(
        f"/chats/{chat_id}/messages",
        json={
            "message": "Review this",
            "text_files": [{"name": "app.py", "content": "print('hi')"}],
        },
    )
    assert resp.status_code == 200
    assert "Attached file `app.py`:" in seen[0][-1]["parts"][0]
    assert "print('hi')" in seen[0][-1]["parts"][0]

    loaded = authed_client.get(f"/chats/{chat_id}").json()
    assert loaded["messages"][0]["attachments"] == [{"name": "app.py", "content": "print('hi')"}]

    # Follow-up turn still carries the attached file content in model history.
    authed_client.post(f"/chats/{chat_id}/messages", json={"message": "Any bugs?"})
    assert "print('hi')" in seen[1][0]["parts"][0]

    # Validation limits
    too_many = [{"name": f"f{i}.py", "content": "x"} for i in range(6)]
    assert (
        authed_client.post(
            f"/chats/{chat_id}/messages", json={"message": "x", "text_files": too_many}
        ).status_code
        == 422
    )


def test_image_generation_tool_event_and_persistence(authed_client, monkeypatch):
    monkeypatch.setattr(
        tools,
        "generate_image",
        lambda prompt, size="1024x1024", cfg=None: {
            "data_url": "data:image/png;base64,FAKEIMG",
            "prompt": prompt,
            "model": "gpt-image-1",
        },
    )
    events, result_text = llm._dispatch_tool("generate_image", {"prompt": "a red cat"}, cfg={})
    assert any("image" in e for e in events)
    assert "FAKEIMG" not in result_text

    def fake_stream(messages, system_prompt, **kwargs):
        assert kwargs.get("image_generation") is True
        yield {"image": {"data_url": "data:image/png;base64,FAKEIMG", "prompt": "a red cat"}}
        yield "Here is your cat."

    monkeypatch.setattr(llm, "stream_chat", fake_stream)
    monkeypatch.setattr(llm, "generate_text", lambda p: "Cat image")
    monkeypatch.setattr(rag, "retrieve", lambda *a, **k: "")

    chat_id = authed_client.post("/chats").json()["id"]
    resp = authed_client.post(
        f"/chats/{chat_id}/messages",
        json={"message": "Draw a cat", "image_generation": True},
    )
    assert resp.status_code == 200
    assert "event: image" in resp.text

    loaded = authed_client.get(f"/chats/{chat_id}").json()
    assert loaded["messages"][1]["images"] == ["data:image/png;base64,FAKEIMG"]


def test_compare_uses_server_preset_and_saves_chat(authed_client, monkeypatch):
    monkeypatch.setattr(
        llm,
        "load_config",
        lambda: {
            **llm.DEFAULTS,
            "provider": "openai",
            "model": "gpt-4o",
            "presets": [
                {
                    "id": "anthropic::claude-sonnet",
                    "provider": "anthropic",
                    "model": "claude-sonnet",
                    "api_key": "sk-secret",
                    "base_url": "",
                    "reasoning": False,
                }
            ],
        },
    )
    captured = []

    def fake_stream(messages, system_prompt, **kwargs):
        captured.append(kwargs.get("config_override"))
        yield "Claude reply"

    monkeypatch.setattr(llm, "stream_chat", fake_stream)

    resp = authed_client.post(
        "/chats/compare",
        json={"message": "Compare this", "preset_id": "anthropic::claude-sonnet"},
    )
    assert resp.status_code == 200
    assert "Claude reply" in resp.text
    assert captured[0]["model"] == "claude-sonnet"
    assert captured[0]["api_key"] == "sk-secret"

    assert (
        authed_client.post(
            "/chats/compare", json={"message": "Hi", "preset_id": "nope"}
        ).status_code
        == 404
    )

    saved = authed_client.post(
        "/chats/compare/save",
        json={
            "model": "claude-sonnet",
            "messages": [
                {"role": "user", "content": "Compare this"},
                {"role": "assistant", "content": "Claude reply"},
            ],
        },
    )
    assert saved.status_code == 200
    loaded = authed_client.get(f"/chats/{saved.json()['id']}").json()
    assert loaded["messages"][1]["model"] == "claude-sonnet"

    # A turn whose reply failed (no assistant message) is dropped so pairs stay aligned.
    gap = authed_client.post(
        "/chats/compare/save",
        json={
            "messages": [
                {"role": "user", "content": "first"},
                {"role": "user", "content": "second"},
                {"role": "assistant", "content": "answer"},
            ],
        },
    )
    msgs = authed_client.get(f"/chats/{gap.json()['id']}").json()["messages"]
    assert [m["parts"][0] for m in msgs] == ["second", "answer"]
