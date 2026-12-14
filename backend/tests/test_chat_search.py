"""Tests for full-text chat search across titles and message contents."""

from schemas.chat import MessageSchema
from services import chat as chat_service


def _seed(client, title: str, messages: list[tuple[str, str]]) -> str:
    user_id = client.get("/me").json()["user_id"]
    sess = chat_service.create_session(user_id)
    sess.title = title
    sess.messages = [MessageSchema(role=role, parts=[text]) for role, text in messages]
    chat_service.save_session(sess, user_id)
    return sess.id


def test_search_matches_titles_and_message_bodies_with_snippets(authed_client):
    by_title = _seed(authed_client, "Docker Setup Guide", [("user", "Hello"), ("model", "Hi")])
    by_body = _seed(
        authed_client,
        "Random Notes",
        [
            ("user", "Can you explain how PostgreSQL vacuuming works?"),
            (
                "model",
                "Sure! "
                + ("background context " * 8)
                + "PostgreSQL autovacuum cleans dead tuples.",
            ),
        ],
    )
    _seed(authed_client, "Unrelated", [("user", "Cats"), ("model", "Meow")])

    resp = authed_client.get("/chats/search", params={"q": "postgresql"})
    assert resp.status_code == 200
    results = resp.json()["results"]
    assert [r["id"] for r in results] == [by_body]
    assert "PostgreSQL" in results[0]["snippet"]

    resp_title = authed_client.get("/chats/search", params={"q": "docker"})
    assert [r["id"] for r in resp_title.json()["results"]] == [by_title]
    assert resp_title.json()["results"][0]["snippet"] == ""


def test_search_escapes_sql_wildcards_and_handles_blank_query(authed_client):
    percent_chat = _seed(authed_client, "100% done", [("user", "Progress is 100%")])
    _seed(authed_client, "Other chat", [("user", "No percent sign here")])

    assert authed_client.get("/chats/search", params={"q": "   "}).json()["results"] == []

    resp = authed_client.get("/chats/search", params={"q": "100%"})
    assert [r["id"] for r in resp.json()["results"]] == [percent_chat]
