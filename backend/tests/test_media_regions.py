from media_regions import classify_source


def test_curated_outlet():
    r = classify_source("https://www.bbc.co.uk/news/world-1")
    assert (r["country"], r["region"], r["type"]) == ("GB", "Europe", "public")


def test_subdomain_matches_parent_outlet():
    assert classify_source("https://news.bbc.co.uk/x")["country"] == "GB"


def test_international_wire():
    r = classify_source("https://www.reuters.com/world/a")
    assert (r["country"], r["region"], r["type"]) == ("INT", "International", "wire")


def test_state_media_is_typed():
    assert classify_source("https://www.aljazeera.com/news/a")["type"] == "state"


def test_country_code_domain_fallback():
    r = classify_source("https://www.example-paper.co.id/story")
    assert r["country"] == "ID"
    assert r["region"] != "Unknown"


def test_government_domain_is_official():
    r = classify_source("https://www.moh.gov.my/news")
    assert r["type"] == "official" and r["country"] == "MY"


def test_models_international_guess_is_never_trusted():
    r = classify_source("https://unknown-blog.example/post", "INT")
    assert r["country"] == "??" and r["region"] == "Unknown"


def test_models_country_guess_used_only_as_last_resort():
    assert classify_source("https://unknown-blog.example/post", "my")["country"] == "MY"
    assert classify_source("https://www.bbc.co.uk/x", "my")["country"] == "GB"  # our list wins


def test_garbage_url_does_not_crash():
    assert classify_source(None)["region"] == "Unknown"
    assert classify_source("not a url")["country"] == "??"
