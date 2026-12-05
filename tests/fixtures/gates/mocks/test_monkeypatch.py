# M0-13/AC5: one banned mock form per fixture.
def test_reads_env(monkeypatch):
    monkeypatch.setenv("CHUB_X", "1")
