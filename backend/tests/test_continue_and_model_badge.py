"""Tests for per-reply model badges and continuing completed or interrupted replies."""

import llm
import rag


def test_model_badge_is_emitted_and_persisted(authed_client, monkeypatch):
    monkeypatch.setattr(
        llm, "load_config", lambda: {**llm.DEFAULTS, "provider": "openai", "model": "gpt-4o-mini"}
    )
    monkeypatch.setattr(llm, "stream_chat", lambda *a, **k: iter(["Hello!"]))
    monkeypatch.setattr(llm, "generate_text", lambda p: "Greeting")
    monkeypatch.setattr(rag, "retrieve", lambda *a, **k: "")

    chat_id = authed_client.post("/chats").json()["id"]
    resp = authed_client.post(f"/chats/{chat_id}/messages", json={"message": "Hi"})
    assert resp.status_code == 200
    assert "event: meta" in resp.text
    assert "gpt-4o-mini" in resp.text

    loaded = authed_client.get(f"/chats/{chat_id}").json()
    assert loaded["messages"][0]["model"] == ""
    assert loaded["messages"][1]["model"] == "gpt-4o-mini"


def test_continue_appends_to_last_saved_reply(authed_client, monkeypatch):
    monkeypatch.setattr(
        llm, "load_config", lambda: {**llm.DEFAULTS, "provider": "openai", "model": "gpt-4o"}
    )
    replies = iter(["Part one ", "and part two."])
    seen_messages = []

    def fake_stream(messages, system_prompt, **kwargs):
        seen_messages.append(messages)
        yield next(replies)

    monkeypatch.setattr(llm, "stream_chat", fake_stream)
    monkeypatch.setattr(llm, "generate_text", lambda p: "Story")
    monkeypatch.setattr(rag, "retrieve", lambda *a, **k: "")

    chat_id = authed_client.post("/chats").json()["id"]
    authed_client.post(f"/chats/{chat_id}/messages", json={"message": "Tell me a story"})

    cont = authed_client.post(f"/chats/{chat_id}/continue", json={})
    assert cont.status_code == 200
    assert "and part two." in cont.text

    loaded = authed_client.get(f"/chats/{chat_id}").json()
    assert len(loaded["messages"]) == 2
    assert loaded["messages"][1]["parts"][0] == "Part one and part two."
    assert any("Continue your previous response" in m["parts"][0] for m in seen_messages[1])


def test_continue_handles_unsaved_interrupted_reply_and_empty_chat(authed_client, monkeypatch):
    monkeypatch.setattr(
        llm,
        "load_config",
        lambda: {**llm.DEFAULTS, "provider": "gemini", "model": "gemini-2.5-flash"},
    )
    monkeypatch.setattr(llm, "stream_chat", lambda *a, **k: iter([" rest of answer."]))
    monkeypatch.setattr(llm, "generate_text", lambda p: "Recovered")

    chat_id = authed_client.post("/chats").json()["id"]
    # Empty chat without partial_reply cannot be continued.
    assert authed_client.post(f"/chats/{chat_id}/continue", json={}).status_code == 400

    cont = authed_client.post(
        f"/chats/{chat_id}/continue",
        json={"user_message": "Explain X", "partial_reply": "Here is the"},
    )
    assert cont.status_code == 200

    loaded = authed_client.get(f"/chats/{chat_id}").json()
    assert [m["parts"][0] for m in loaded["messages"]] == [
        "Explain X",
        "Here is the rest of answer.",
    ]
    assert loaded["messages"][1]["model"] == "gemini-2.5-flash"
