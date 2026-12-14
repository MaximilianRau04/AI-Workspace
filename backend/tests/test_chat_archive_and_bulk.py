"""Tests for chat archiving and bulk chat operations."""

from schemas.chat import MessageSchema
from services import chat as chat_service


def _seed(client, title: str) -> str:
    user_id = client.get("/me").json()["user_id"]
    sess = chat_service.create_session(user_id)
    sess.title = title
    sess.messages = [MessageSchema(role="user", parts=[f"Body of {title}"])]
    chat_service.save_session(sess, user_id)
    return sess.id


def test_archive_and_unarchive_chat(authed_client):
    c1 = _seed(authed_client, "Alpha")
    c2 = _seed(authed_client, "Beta")
    authed_client.patch(f"/chats/{c1}/pin", json={"pinned": True})

    resp = authed_client.patch(f"/chats/{c1}/archive", json={"archived": True})
    assert resp.status_code == 200
    assert resp.json()["archived"] is True

    active_ids = [c["id"] for c in authed_client.get("/chats").json()["chats"]]
    archived = authed_client.get("/chats", params={"archived": "true"}).json()["chats"]
    assert active_ids == [c2]
    assert [c["id"] for c in archived] == [c1]
    assert archived[0]["pinned"] is False
    # Archived chats do not clutter active search results.
    assert authed_client.get("/chats/search", params={"q": "Alpha"}).json()["results"] == []

    assert authed_client.patch(f"/chats/{c1}/archive", json={"archived": False}).status_code == 200
    assert {c["id"] for c in authed_client.get("/chats").json()["chats"]} == {c1, c2}


def test_bulk_archive_move_unarchive_and_delete(authed_client):
    c1 = _seed(authed_client, "One")
    c2 = _seed(authed_client, "Two")
    c3 = _seed(authed_client, "Three")
    folder_id = authed_client.post("/folders", json={"name": "Work"}).json()["id"]

    # Bulk move
    mv = authed_client.post(
        "/chats/bulk", json={"ids": [c1, c2], "action": "move", "folder_id": folder_id}
    )
    assert mv.status_code == 200
    assert mv.json()["affected"] == 2
    by_id = {c["id"]: c for c in authed_client.get("/chats").json()["chats"]}
    assert by_id[c1]["folder_id"] == folder_id
    assert by_id[c2]["folder_id"] == folder_id
    assert by_id[c3]["folder_id"] is None

    # Bulk archive + unarchive
    assert (
        authed_client.post("/chats/bulk", json={"ids": [c1, c2], "action": "archive"}).json()[
            "affected"
        ]
        == 2
    )
    assert [c["id"] for c in authed_client.get("/chats").json()["chats"]] == [c3]
    assert len(authed_client.get("/chats", params={"archived": "true"}).json()["chats"]) == 2

    assert (
        authed_client.post("/chats/bulk", json={"ids": [c1], "action": "unarchive"}).json()[
            "affected"
        ]
        == 1
    )
    assert {c["id"] for c in authed_client.get("/chats").json()["chats"]} == {c1, c3}

    # Bulk delete
    dl = authed_client.post("/chats/bulk", json={"ids": [c1, c2], "action": "delete"})
    assert dl.status_code == 200
    assert dl.json()["affected"] == 2
    assert [c["id"] for c in authed_client.get("/chats").json()["chats"]] == [c3]
    assert authed_client.get("/chats", params={"archived": "true"}).json()["chats"] == []
