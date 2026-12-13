"""A temporary chat must never be saved, titled, or read from / written to the user's memory."""

import pytest

import llm
import rag
from routes.config import save_user_memory
from services import chat as chat_service


@pytest.fixture
def fake_llm(monkeypatch):
    calls = {"system_prompts": [], "titles": 0, "memory_checks": 0}

    def stream_chat(messages, system_prompt, **kwargs):
        calls["system_prompts"].append(system_prompt)
        yield "Hi there"

    def generate_text(prompt):
        calls["titles"] += 1
        return "A title"

    def should_extract_memory(messages):
        calls["memory_checks"] += 1
        return False

    monkeypatch.setattr(llm, "stream_chat", stream_chat)
    monkeypatch.setattr(llm, "generate_text", generate_text)
    monkeypatch.setattr(rag, "retrieve", lambda *a, **k: "")
    monkeypatch.setattr(chat_service, "should_extract_memory", should_extract_memory)
    return calls


def _send(client, temporary: bool) -> str:
    user_id = client.get("/me").json()["user_id"]
    save_user_memory(user_id, "likes cats")
    chat_id = client.post("/chats", json={"temporary": temporary}).json()["id"]
    resp = client.post(f"/chats/{chat_id}/messages", json={"message": "Hello"})
    assert resp.status_code == 200
    assert '"[DONE]"' in resp.text
    return chat_id


def test_temporary_chat_is_not_saved_and_skips_memory(authed_client, fake_llm):
    chat_id = _send(authed_client, temporary=True)

    assert chat_id not in [c["id"] for c in authed_client.get("/chats").json()["chats"]]
    assert authed_client.get(f"/chats/{chat_id}").status_code == 404
    assert "likes cats" not in fake_llm["system_prompts"][0]
    assert fake_llm["titles"] == 0
    assert fake_llm["memory_checks"] == 0

    # The conversation still continues within the temporary chat.
    resp = authed_client.post(f"/chats/{chat_id}/messages", json={"message": "Again"})
    assert resp.status_code == 200
    assert authed_client.get(f"/chats/{chat_id}").status_code == 404


def test_normal_chat_is_saved_and_uses_memory(authed_client, fake_llm):
    chat_id = _send(authed_client, temporary=False)

    assert chat_id in [c["id"] for c in authed_client.get("/chats").json()["chats"]]
    assert "likes cats" in fake_llm["system_prompts"][0]
    assert fake_llm["titles"] == 1
    assert fake_llm["memory_checks"] == 1


def test_create_chat_without_body_still_works(authed_client):
    resp = authed_client.post("/chats")
    assert resp.status_code == 200
    assert resp.json()["id"]
