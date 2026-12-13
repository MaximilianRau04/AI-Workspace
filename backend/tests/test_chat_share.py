from fastapi.testclient import TestClient

from schemas.chat import MessageSchema
from services import chat as chat_service


def _saved_chat(client) -> str:
    user_id = client.get("/me").json()["user_id"]
    sess = chat_service.create_session(user_id)
    sess.title = "Geteilt"
    sess.summary = "Vorher ging es um Mathe."
    sess.messages = [
        MessageSchema(role="user", parts=["Was ist 6*7?"]),
        MessageSchema(
            role="model",
            parts=["42"],
            tool_calls=[{"name": "execute_code", "args": {}, "result": "secret output"}],
        ),
    ]
    chat_service.save_session(sess, user_id)
    return sess.id


def _anonymous():
    from app import app

    return TestClient(app)


def _listed(client, chat_id: str) -> dict:
    return next(c for c in client.get("/chats").json()["chats"] if c["id"] == chat_id)


def test_shared_chat_is_public_and_read_only(authed_client):
    chat_id = _saved_chat(authed_client)
    assert _listed(authed_client, chat_id)["shared"] is False

    token = authed_client.post(f"/chats/{chat_id}/share").json()["token"]
    assert len(token) >= 20
    assert _listed(authed_client, chat_id)["shared"] is True

    with _anonymous() as anon:
        resp = anon.get(f"/shared/{token}")
    assert resp.status_code == 200
    data = resp.json()
    assert data["title"] == "Geteilt"
    assert data["summary"] == "Vorher ging es um Mathe."
    assert data["messages"] == [
        {"role": "user", "content": "Was ist 6*7?", "images": []},
        {"role": "assistant", "content": "42", "images": []},
    ]
    assert "secret output" not in resp.text
    assert "user_id" not in data


def test_sharing_again_keeps_the_link_and_unsharing_revokes_it(authed_client):
    chat_id = _saved_chat(authed_client)
    token = authed_client.post(f"/chats/{chat_id}/share").json()["token"]
    assert authed_client.post(f"/chats/{chat_id}/share").json()["token"] == token

    assert authed_client.delete(f"/chats/{chat_id}/share").status_code == 200
    with _anonymous() as anon:
        assert anon.get(f"/shared/{token}").status_code == 404
    assert _listed(authed_client, chat_id)["shared"] is False


def test_share_endpoints_need_an_existing_chat(authed_client):
    assert authed_client.post("/chats/nope/share").status_code == 404
    assert authed_client.delete("/chats/nope/share").status_code == 404
    with _anonymous() as anon:
        assert anon.get("/shared/not-a-token").status_code == 404
        assert anon.post(f"/chats/{_saved_chat(authed_client)}/share").status_code == 401
