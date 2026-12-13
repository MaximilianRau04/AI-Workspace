import json

from schemas.chat import MessageSchema
from services import chat as chat_service


def _saved_chat(client, title: str = "Über Tests") -> str:
    user_id = client.get("/me").json()["user_id"]
    sess = chat_service.create_session(user_id)
    sess.title = title
    sess.messages = [
        MessageSchema(role="user", parts=["Hallo"], images=["data:image/png;base64,AAA"]),
        MessageSchema(role="model", parts=["Hi! **Wie** kann ich helfen?"]),
    ]
    chat_service.save_session(sess, user_id)
    return sess.id


def test_export_markdown(authed_client):
    chat_id = _saved_chat(authed_client)
    resp = authed_client.get(f"/chats/{chat_id}/export")

    assert resp.status_code == 200
    assert resp.headers["content-type"].startswith("text/markdown")
    assert "filename*=UTF-8''%C3%9Cber-Tests.md" in resp.headers["content-disposition"]
    assert resp.text == (
        "# Über Tests\n\n"
        "## You\n\n_[1 image(s) attached]_\n\nHallo\n\n"
        "## Assistant\n\nHi! **Wie** kann ich helfen?\n"
    )


def test_export_json(authed_client):
    chat_id = _saved_chat(authed_client)
    resp = authed_client.get(f"/chats/{chat_id}/export?format=json")

    assert resp.status_code == 200
    data = json.loads(resp.text)
    assert data["title"] == "Über Tests"
    assert [m["role"] for m in data["messages"]] == ["user", "assistant"]
    assert data["messages"][0]["images"] == ["data:image/png;base64,AAA"]
    assert "tool_calls" not in data["messages"][1]


def test_export_mentions_summary_and_falls_back_on_empty_title(authed_client):
    user_id = authed_client.get("/me").json()["user_id"]
    sess = chat_service.create_session(user_id)
    sess.summary = "Wir haben\nüber Katzen gesprochen."
    chat_service.save_session(sess, user_id)

    resp = authed_client.get(f"/chats/{sess.id}/export")
    assert resp.text.startswith(
        "# Chat\n\n> **Summary of earlier messages:** Wir haben über Katzen"
    )
    assert "filename*=UTF-8''chat.md" in resp.headers["content-disposition"]


def test_export_rejects_unknown_format_and_missing_chat(authed_client):
    chat_id = _saved_chat(authed_client)
    assert authed_client.get(f"/chats/{chat_id}/export?format=pdf").status_code == 422
    assert authed_client.get("/chats/does-not-exist/export").status_code == 404
