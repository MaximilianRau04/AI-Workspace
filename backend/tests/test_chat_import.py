"""Tests for importing AI Workspace and ChatGPT JSON conversation exports."""

from fastapi.testclient import TestClient


def test_import_workspace_export_and_filter_unsafe_images(authed_client):
    payload = {
        "title": "Imported Workspace Chat",
        "summary": "Earlier context",
        "messages": [
            {
                "role": "user",
                "content": "Look at this",
                "images": ["data:image/png;base64,AAA", "https://evil.example/x.png"],
            },
            {"role": "assistant", "content": "Nice picture!"},
        ],
    }
    resp = authed_client.post("/chats/import", json=payload)
    assert resp.status_code == 200
    data = resp.json()
    assert data["imported"] == 1

    loaded = authed_client.get(f"/chats/{data['ids'][0]}").json()
    assert loaded["title"] == "Imported Workspace Chat"
    assert [m["role"] for m in loaded["messages"]] == ["user", "model"]
    assert loaded["messages"][0]["images"] == ["data:image/png;base64,AAA"]
    assert loaded["messages"][1]["parts"][0] == "Nice picture!"


def test_import_chatgpt_conversations_json_follows_active_branch(authed_client):
    chatgpt_export = [
        {
            "title": "ChatGPT Thread",
            "create_time": 1700000000,
            "update_time": 1700000100,
            "current_node": "n3",
            "mapping": {
                "root": {"id": "root", "parent": None, "message": None},
                "n1": {
                    "id": "n1",
                    "parent": "root",
                    "message": {
                        "author": {"role": "user"},
                        "content": {"parts": ["Hello GPT"]},
                    },
                },
                "n2_abandoned": {
                    "id": "n2_abandoned",
                    "parent": "n1",
                    "message": {
                        "author": {"role": "assistant"},
                        "content": {"parts": ["Old branch"]},
                    },
                },
                "n2": {
                    "id": "n2",
                    "parent": "n1",
                    "message": {
                        "author": {"role": "assistant"},
                        "content": {"parts": ["Hi human!"]},
                    },
                },
                "n3": {
                    "id": "n3",
                    "parent": "n2",
                    "message": {
                        "author": {"role": "user"},
                        "content": {"parts": ["Thanks"]},
                    },
                },
            },
        }
    ]
    resp = authed_client.post("/chats/import", json=chatgpt_export)
    assert resp.status_code == 200
    chat_id = resp.json()["ids"][0]

    loaded = authed_client.get(f"/chats/{chat_id}").json()
    assert loaded["title"] == "ChatGPT Thread"
    assert [m["parts"][0] for m in loaded["messages"]] == ["Hello GPT", "Hi human!", "Thanks"]


def test_import_validation_and_auth(authed_client):
    from app import app

    assert authed_client.post("/chats/import", json=[]).status_code == 400
    assert (
        authed_client.post("/chats/import", json={"title": "Empty", "messages": []}).status_code
        == 400
    )
    too_many = [
        {"title": f"C{i}", "messages": [{"role": "user", "content": "hi"}]} for i in range(101)
    ]
    assert authed_client.post("/chats/import", json=too_many).status_code == 400

    with TestClient(app) as anon:
        assert anon.post("/chats/import", json=[]).status_code == 401
