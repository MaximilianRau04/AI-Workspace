"""Tests for branching (forking) own chats and continuing publicly shared chats."""

import uuid

from fastapi.testclient import TestClient

from schemas.chat import MessageSchema
from services import chat as chat_service


def _new_user_client(app) -> TestClient:
    c = TestClient(app)
    resp = c.post(
        "/register",
        json={"username": f"fork_{uuid.uuid4().hex[:8]}", "password": "testpass123"},
    )
    assert resp.status_code == 200, resp.text
    return c


def _seed_multi_turn_chat(client) -> str:
    user_id = client.get("/me").json()["user_id"]
    sess = chat_service.create_session(user_id)
    sess.title = "Planning"
    sess.summary = "Earlier summary"
    sess.messages = [
        MessageSchema(role="user", parts=["Turn 1"], images=["data:image/png;base64,AAA"]),
        MessageSchema(
            role="model",
            parts=["Reply 1"],
            tool_calls=[{"name": "web_search", "args": {}, "result": "private trace"}],
        ),
        MessageSchema(role="user", parts=["Turn 2"]),
        MessageSchema(role="model", parts=["Reply 2"]),
    ]
    chat_service.save_session(sess, user_id)
    return sess.id


def test_fork_own_chat_at_pair_index_preserves_prefix_and_leaves_original_intact(authed_client):
    chat_id = _seed_multi_turn_chat(authed_client)

    resp = authed_client.post(f"/chats/{chat_id}/fork", json={"pair_index": 0})
    assert resp.status_code == 200
    forked_id = resp.json()["id"]
    assert forked_id != chat_id
    assert resp.json()["title"] == "Planning (branch)"

    forked = authed_client.get(f"/chats/{forked_id}").json()
    assert [m["parts"][0] for m in forked["messages"]] == ["Turn 1", "Reply 1"]
    assert forked["messages"][0]["images"] == ["data:image/png;base64,AAA"]

    original = authed_client.get(f"/chats/{chat_id}").json()
    assert [m["parts"][0] for m in original["messages"]] == [
        "Turn 1",
        "Reply 1",
        "Turn 2",
        "Reply 2",
    ]


def test_fork_validation_and_missing_chat(authed_client):
    chat_id = _seed_multi_turn_chat(authed_client)
    assert authed_client.post(f"/chats/{chat_id}/fork", json={"pair_index": -1}).status_code == 400
    assert authed_client.post("/chats/missing/fork").status_code == 404


def test_fork_shared_chat_copies_public_messages_into_other_user_without_private_data(
    authed_client,
):
    from app import app

    alice = authed_client
    chat_id = _seed_multi_turn_chat(alice)
    folder_id = alice.post("/folders", json={"name": "Private"}).json()["id"]
    alice.patch(f"/chats/{chat_id}/folder", json={"folder_id": folder_id})
    token = alice.post(f"/chats/{chat_id}/share").json()["token"]

    with _new_user_client(app) as bob:
        resp = bob.post(f"/shared/{token}/fork")
        assert resp.status_code == 200
        bob_chat_id = resp.json()["id"]
        assert bob_chat_id != chat_id

        bob_id = bob.get("/me").json()["user_id"]
        bob_sess = chat_service.get_session_by_id(bob_chat_id, bob_id)
        assert bob_sess is not None
        assert bob_sess.summary == "Earlier summary"
        assert [m.parts[0] for m in bob_sess.messages] == [
            "Turn 1",
            "Reply 1",
            "Turn 2",
            "Reply 2",
        ]
        # Tool calls and owner folder/prompt must never leak into Bob's copy.
        assert all(m.tool_calls == [] for m in bob_sess.messages)
        assert bob_sess.prompt_id is None
        listed = next(c for c in bob.get("/chats").json()["chats"] if c["id"] == bob_chat_id)
        assert listed["folder_id"] is None


def test_fork_shared_chat_requires_auth_and_valid_token(authed_client):
    from app import app

    chat_id = _seed_multi_turn_chat(authed_client)
    token = authed_client.post(f"/chats/{chat_id}/share").json()["token"]

    with TestClient(app) as anon:
        assert anon.post(f"/shared/{token}/fork").status_code == 401
    assert authed_client.post("/shared/not-a-token/fork").status_code == 404
