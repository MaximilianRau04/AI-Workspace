"""Tests for TTS text cleanup and empty/punctuation-only chunks."""

import edge_tts


def test_tts_skips_punctuation_only_markdown_chunks(authed_client, monkeypatch):
    called = False

    class BoomCommunicate:
        def __init__(self, *a, **k):
            nonlocal called
            called = True

    monkeypatch.setattr(edge_tts, "Communicate", BoomCommunicate)

    resp = authed_client.post("/tts", json={"text": "---"})
    assert resp.status_code == 204
    assert resp.content == b""
    assert not called


def test_tts_strips_markdown_link_urls_and_images(authed_client, monkeypatch):
    captured = []

    class FakeCommunicate:
        def __init__(self, text, voice, rate="+0%"):
            captured.append(text)

        async def stream(self):
            yield {"type": "audio", "data": b"MP3"}

    monkeypatch.setattr(edge_tts, "Communicate", FakeCommunicate)

    resp = authed_client.post(
        "/tts",
        json={"text": "Siehe [die Doku](https://example.com/a/b) und ![Bild](https://x/y.png)."},
    )
    assert resp.status_code == 200
    assert resp.content == b"MP3"
    assert captured == ["Siehe die Doku und ."]
