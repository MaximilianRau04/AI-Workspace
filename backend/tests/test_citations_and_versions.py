"""Tests for persistent citations (RAG + web + tools) and reply versions (< 1/2 >)."""

import llm
import rag
from services import chat as chat_service


def test_extract_rag_sources_and_deduplication():
    ctx = (
        "Relevant context from documents:\n\n"
        "[manual.pdf]\nFirst passage about setup.\n\n---\n\n"
        "[manual.pdf]\nSecond passage from same file.\n\n---\n\n"
        "[notes.md]\nExtra details."
    )
    sources = chat_service.extract_rag_sources(ctx, scope="global")
    assert [s["title"] for s in sources] == ["manual.pdf", "notes.md"]
    assert sources[0]["type"] == "doc"
    assert sources[0]["scope"] == "global"

    merged = chat_service.merge_sources(
        sources,
        [
            {"type": "doc", "title": "manual.pdf"},
            {"type": "web", "title": "Example", "url": "https://example.com"},
            {"type": "web", "title": "Example dup", "url": "https://example.com"},
        ],
    )
    assert len(merged) == 3
    assert merged[-1]["url"] == "https://example.com"


def test_citations_stream_and_persist_across_reloads(authed_client, monkeypatch):
    def fake_stream(messages, system_prompt, **kwargs):
        yield {
            "sources": [
                {
                    "type": "web",
                    "title": "FastAPI Docs",
                    "url": "https://fastapi.tiangolo.com",
                    "snippet": "Modern Python web framework",
                }
            ]
        }
        yield "Here is what I found."

    monkeypatch.setattr(llm, "stream_chat", fake_stream)
    monkeypatch.setattr(llm, "generate_text", lambda p: "Citations chat")
    monkeypatch.setattr(
        rag,
        "retrieve",
        lambda *a, **k: "Relevant context from documents:\n\n[guide.md]\nImportant fact.",
    )

    chat_id = authed_client.post("/chats").json()["id"]
    resp = authed_client.post(f"/chats/{chat_id}/messages", json={"message": "Check docs"})
    assert resp.status_code == 200
    assert "event: sources" in resp.text
    assert "guide.md" in resp.text
    assert "fastapi.tiangolo.com" in resp.text

    loaded = authed_client.get(f"/chats/{chat_id}").json()
    bot_sources = loaded["messages"][1]["sources"]
    assert [s["title"] for s in bot_sources] == ["guide.md", "FastAPI Docs"]


def test_reply_versions_preserve_branches_and_switch_cleanly(authed_client, monkeypatch):
    replies = iter(["First answer", "Follow-up answer", "Regenerated answer"])

    def fake_stream(messages, system_prompt, **kwargs):
        yield next(replies)

    monkeypatch.setattr(llm, "stream_chat", fake_stream)
    monkeypatch.setattr(llm, "generate_text", lambda p: "Versioned chat")
    monkeypatch.setattr(rag, "retrieve", lambda *a, **k: "")

    chat_id = authed_client.post("/chats").json()["id"]
    assert (
        authed_client.post(f"/chats/{chat_id}/messages", json={"message": "Q1"}).status_code == 200
    )
    assert (
        authed_client.post(f"/chats/{chat_id}/messages", json={"message": "Q2"}).status_code == 200
    )

    # Regenerate / edit pair 0 -> creates version 2 while keeping version 1 (including Q2/Follow-up)
    regen = authed_client.post(
        f"/chats/{chat_id}/messages", json={"message": "Q1 edited", "pair_index": 0}
    )
    assert regen.status_code == 200
    assert "event: versions" in regen.text

    detail = authed_client.get(f"/chats/{chat_id}").json()
    assert detail["version_info"] == {"0": {"index": 1, "total": 2}}
    assert [m["parts"][0] for m in detail["messages"]] == ["Q1 edited", "Regenerated answer"]

    # Switch back to version 0 -> restores both turns from branch 0
    sw0 = authed_client.patch(
        f"/chats/{chat_id}/versions", json={"pair_index": 0, "version_index": 0}
    )
    assert sw0.status_code == 200
    data0 = sw0.json()
    assert data0["version_info"] == {"0": {"index": 0, "total": 2}}
    assert [m["parts"][0] for m in data0["messages"]] == [
        "Q1",
        "First answer",
        "Q2",
        "Follow-up answer",
    ]

    # Switch forward to version 1 again
    sw1 = authed_client.patch(
        f"/chats/{chat_id}/versions", json={"pair_index": 0, "version_index": 1}
    )
    assert sw1.status_code == 200
    assert [m["parts"][0] for m in sw1.json()["messages"]] == ["Q1 edited", "Regenerated answer"]

    # Invalid version index rejected
    assert (
        authed_client.patch(
            f"/chats/{chat_id}/versions", json={"pair_index": 0, "version_index": 9}
        ).status_code
        == 400
    )


def test_failed_regenerate_restores_previous_messages(authed_client, monkeypatch):
    should_fail = {"flag": False}

    def fake_stream(messages, system_prompt, **kwargs):
        if should_fail["flag"]:
            raise RuntimeError("provider down")
        yield "Original answer"

    monkeypatch.setattr(llm, "stream_chat", fake_stream)
    monkeypatch.setattr(llm, "generate_text", lambda p: "Test")
    monkeypatch.setattr(rag, "retrieve", lambda *a, **k: "")

    chat_id = authed_client.post("/chats").json()["id"]
    authed_client.post(f"/chats/{chat_id}/messages", json={"message": "Hello"})

    should_fail["flag"] = True
    resp = authed_client.post(
        f"/chats/{chat_id}/messages", json={"message": "Hello", "pair_index": 0}
    )
    assert "event: error" in resp.text

    loaded = authed_client.get(f"/chats/{chat_id}").json()
    assert [m["parts"][0] for m in loaded["messages"]] == ["Hello", "Original answer"]
