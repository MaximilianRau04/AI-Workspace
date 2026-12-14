"""Tests for reasoning effort resolution, config sync and per-message overrides."""

import llm
import rag


def test_resolve_reasoning_effort_precedence():
    assert llm.resolve_reasoning_effort({}) == "off"
    assert llm.resolve_reasoning_effort({"reasoning": True}) == "medium"
    assert llm.resolve_reasoning_effort({"reasoning": True, "reasoning_effort": "low"}) == "low"
    assert (
        llm.resolve_reasoning_effort({"reasoning_effort": "low"}, override="high") == "high"
    )
    assert llm.resolve_reasoning_effort({"reasoning_effort": "high"}, override="off") == "off"


def test_model_config_syncs_reasoning_effort_and_legacy_flag(admin_client, tmp_path, monkeypatch):
    monkeypatch.setattr(llm, "CONFIG_FILE", str(tmp_path / "model_config.json"))

    resp = admin_client.post("/config/model", json={"reasoning_effort": "high"})
    assert resp.status_code == 200
    model = admin_client.get("/config").json()["model"]
    assert model["reasoning_effort"] == "high"
    assert model["reasoning"] is True

    resp = admin_client.post("/config/model", json={"reasoning_effort": "off"})
    assert resp.status_code == 200
    model = admin_client.get("/config").json()["model"]
    assert model["reasoning_effort"] == "off"
    assert model["reasoning"] is False

    # Legacy boolean-only caller still works.
    resp = admin_client.post("/config/model", json={"reasoning": True})
    assert resp.status_code == 200
    model = admin_client.get("/config").json()["model"]
    assert model["reasoning_effort"] == "medium"
    assert model["reasoning"] is True


def test_send_message_forwards_reasoning_effort_and_validates(authed_client, monkeypatch):
    seen = []

    def fake_stream(messages, system_prompt, **kwargs):
        seen.append(kwargs.get("reasoning_effort"))
        yield "Answer"

    monkeypatch.setattr(llm, "stream_chat", fake_stream)
    monkeypatch.setattr(llm, "generate_text", lambda p: "Title")
    monkeypatch.setattr(rag, "retrieve", lambda *a, **k: "")

    chat_id = authed_client.post("/chats").json()["id"]
    resp = authed_client.post(
        f"/chats/{chat_id}/messages",
        json={"message": "Solve this", "reasoning_effort": "high"},
    )
    assert resp.status_code == 200
    assert seen == ["high"]

    bad = authed_client.post(
        f"/chats/{chat_id}/messages",
        json={"message": "Solve this", "reasoning_effort": "ultra"},
    )
    assert bad.status_code == 422
