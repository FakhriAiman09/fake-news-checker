"""Where a source is published, so we can check that evidence is not coming from one part of the world only.

Lookup order: curated outlet list -> country-code top-level domain -> "Unknown".
Add outlets to OUTLETS as you meet them; the key is the registrable domain.
"""
from urllib.parse import urlparse

# region names used throughout the app
AFRICA, ASIA_EAST, ASIA_SE, ASIA_SOUTH, EUROPE, LATAM, MIDEAST, N_AMERICA, OCEANIA, INTL = (
    "Africa", "East Asia", "Southeast Asia", "South Asia", "Europe", "Latin America",
    "Middle East", "North America", "Oceania", "International",
)

# domain: (country ISO-2 or "INT", type)   type: wire | public | private | state | factcheck | official | academic
OUTLETS = {
    # International wires / bodies
    "reuters.com": ("INT", "wire"), "apnews.com": ("INT", "wire"), "afp.com": ("INT", "wire"),
    "factcheck.afp.com": ("INT", "factcheck"), "un.org": ("INT", "official"), "who.int": ("INT", "official"),
    "worldbank.org": ("INT", "official"), "imf.org": ("INT", "official"), "unicef.org": ("INT", "official"),
    "nature.com": ("INT", "academic"), "science.org": ("INT", "academic"), "thelancet.com": ("INT", "academic"),
    "pubmed.ncbi.nlm.nih.gov": ("INT", "academic"), "wikipedia.org": ("INT", "private"),
    # Science / health publishers
    "webmd.com": ("US", "private"), "mayoclinic.org": ("US", "private"), "healthline.com": ("US", "private"),
    "scientificamerican.com": ("US", "private"), "sciencedaily.com": ("US", "private"), "livescience.com": ("US", "private"),
    "nationalgeographic.com": ("US", "private"), "aicr.org": ("US", "private"), "cancer.org": ("US", "private"),
    "newscientist.com": ("GB", "private"), "nhs.uk": ("GB", "official"), "theconversation.com": ("AU", "private"),
    "nasa.gov": ("US", "official"), "esa.int": ("INT", "official"), "ipcc.ch": ("INT", "official"), "wmo.int": ("INT", "official"),
    "copernicus.eu": ("INT", "official"), "noaa.gov": ("US", "official"), "ncbi.nlm.nih.gov": ("US", "official"),
    "britannica.com": ("US", "private"),
    # North America
    "nytimes.com": ("US", "private"), "washingtonpost.com": ("US", "private"), "cnn.com": ("US", "private"),
    "foxnews.com": ("US", "private"), "npr.org": ("US", "public"), "pbs.org": ("US", "public"),
    "politifact.com": ("US", "factcheck"), "snopes.com": ("US", "factcheck"), "factcheck.org": ("US", "factcheck"),
    "usatoday.com": ("US", "private"), "wsj.com": ("US", "private"), "bloomberg.com": ("US", "private"),
    "nbcnews.com": ("US", "private"), "cbsnews.com": ("US", "private"), "abcnews.go.com": ("US", "private"),
    "voanews.com": ("US", "state"), "rferl.org": ("US", "state"),
    "cbc.ca": ("CA", "public"), "theglobeandmail.com": ("CA", "private"),
    # Europe
    "bbc.com": ("GB", "public"), "bbc.co.uk": ("GB", "public"), "theguardian.com": ("GB", "private"),
    "ft.com": ("GB", "private"), "fullfact.org": ("GB", "factcheck"), "economist.com": ("GB", "private"),
    "dw.com": ("DE", "public"), "spiegel.de": ("DE", "private"), "correctiv.org": ("DE", "factcheck"),
    "france24.com": ("FR", "public"), "lemonde.fr": ("FR", "private"), "rfi.fr": ("FR", "public"),
    "euronews.com": ("FR", "private"), "elpais.com": ("ES", "private"), "maldita.es": ("ES", "factcheck"),
    "newtral.es": ("ES", "factcheck"), "ansa.it": ("IT", "wire"), "politico.eu": ("BE", "private"),
    "tass.com": ("RU", "state"), "tass.ru": ("RU", "state"), "rt.com": ("RU", "state"), "meduza.io": ("LV", "private"),
    "kyivindependent.com": ("UA", "private"), "stopfake.org": ("UA", "factcheck"),
    # Middle East
    "aljazeera.com": ("QA", "state"), "aljazeera.net": ("QA", "state"), "alarabiya.net": ("SA", "state"),
    "middleeasteye.net": ("GB", "private"), "haaretz.com": ("IL", "private"), "timesofisrael.com": ("IL", "private"),
    "aa.com.tr": ("TR", "state"), "trtworld.com": ("TR", "state"), "dailysabah.com": ("TR", "private"),
    "presstv.ir": ("IR", "state"), "thenationalnews.com": ("AE", "private"), "arabnews.com": ("SA", "private"),
    "misbar.com": ("QA", "factcheck"), "fatabyyano.net": ("JO", "factcheck"),
    # South Asia
    "thehindu.com": ("IN", "private"), "indianexpress.com": ("IN", "private"), "ndtv.com": ("IN", "private"),
    "hindustantimes.com": ("IN", "private"), "altnews.in": ("IN", "factcheck"), "boomlive.in": ("IN", "factcheck"),
    "dawn.com": ("PK", "private"), "geo.tv": ("PK", "private"), "thedailystar.net": ("BD", "private"),
    "dailymirror.lk": ("LK", "private"),
    # East Asia
    "scmp.com": ("HK", "private"), "xinhuanet.com": ("CN", "state"), "news.cn": ("CN", "state"),
    "cgtn.com": ("CN", "state"), "globaltimes.cn": ("CN", "state"), "chinadaily.com.cn": ("CN", "state"),
    "nhk.or.jp": ("JP", "public"), "japantimes.co.jp": ("JP", "private"), "asahi.com": ("JP", "private"),
    "yna.co.kr": ("KR", "wire"), "koreaherald.com": ("KR", "private"), "koreatimes.co.kr": ("KR", "private"),
    "taipeitimes.com": ("TW", "private"), "focustaiwan.tw": ("TW", "public"), "tfc-taiwan.org.tw": ("TW", "factcheck"),
    # Southeast Asia
    "bernama.com": ("MY", "wire"), "malaysiakini.com": ("MY", "private"), "thestar.com.my": ("MY", "private"),
    "nst.com.my": ("MY", "private"), "freemalaysiatoday.com": ("MY", "private"), "sebenarnya.my": ("MY", "official"),
    "malaymail.com": ("MY", "private"), "astroawani.com": ("MY", "private"), "bharian.com.my": ("MY", "private"),
    "straitstimes.com": ("SG", "private"), "channelnewsasia.com": ("SG", "public"), "cna.asia": ("SG", "public"),
    "kompas.com": ("ID", "private"), "tempo.co": ("ID", "private"), "antaranews.com": ("ID", "wire"),
    "cekfakta.com": ("ID", "factcheck"), "turnbackhoax.id": ("ID", "factcheck"), "thejakartapost.com": ("ID", "private"),
    "rappler.com": ("PH", "private"), "inquirer.net": ("PH", "private"), "bangkokpost.com": ("TH", "private"),
    "vnexpress.net": ("VN", "private"), "vietnamnews.vn": ("VN", "state"),
    # Africa
    "allafrica.com": ("INT", "private"), "dailymaverick.co.za": ("ZA", "private"), "news24.com": ("ZA", "private"),
    "africacheck.org": ("ZA", "factcheck"), "premiumtimesng.com": ("NG", "private"), "punchng.com": ("NG", "private"),
    "nation.africa": ("KE", "private"), "theeastafrican.co.ke": ("KE", "private"), "ahram.org.eg": ("EG", "state"),
    "pesacheck.org": ("KE", "factcheck"),
    # Latin America
    "folha.uol.com.br": ("BR", "private"), "g1.globo.com": ("BR", "private"), "aosfatos.org": ("BR", "factcheck"),
    "clarin.com": ("AR", "private"), "lanacion.com.ar": ("AR", "private"), "chequeado.com": ("AR", "factcheck"),
    "eluniversal.com.mx": ("MX", "private"), "animalpolitico.com": ("MX", "private"), "eltiempo.com": ("CO", "private"),
    "colombiacheck.com": ("CO", "factcheck"), "telesurtv.net": ("VE", "state"),
    # Oceania
    "abc.net.au": ("AU", "public"), "smh.com.au": ("AU", "private"), "rnz.co.nz": ("NZ", "public"),
    "aap.com.au": ("AU", "wire"),
}

COUNTRY_REGION = {
    "US": N_AMERICA, "CA": N_AMERICA, "MX": LATAM,
    "GB": EUROPE, "IE": EUROPE, "DE": EUROPE, "FR": EUROPE, "ES": EUROPE, "IT": EUROPE, "NL": EUROPE, "BE": EUROPE,
    "PT": EUROPE, "SE": EUROPE, "NO": EUROPE, "DK": EUROPE, "FI": EUROPE, "PL": EUROPE, "CH": EUROPE, "AT": EUROPE,
    "RU": EUROPE, "UA": EUROPE, "LV": EUROPE, "GR": EUROPE, "CZ": EUROPE, "RO": EUROPE, "HU": EUROPE,
    "QA": MIDEAST, "SA": MIDEAST, "AE": MIDEAST, "IL": MIDEAST, "PS": MIDEAST, "TR": MIDEAST, "IR": MIDEAST,
    "IQ": MIDEAST, "JO": MIDEAST, "LB": MIDEAST, "EG": MIDEAST, "SY": MIDEAST, "YE": MIDEAST, "KW": MIDEAST,
    "IN": ASIA_SOUTH, "PK": ASIA_SOUTH, "BD": ASIA_SOUTH, "LK": ASIA_SOUTH, "NP": ASIA_SOUTH, "AF": ASIA_SOUTH,
    "CN": ASIA_EAST, "HK": ASIA_EAST, "TW": ASIA_EAST, "JP": ASIA_EAST, "KR": ASIA_EAST, "MN": ASIA_EAST,
    "MY": ASIA_SE, "SG": ASIA_SE, "ID": ASIA_SE, "PH": ASIA_SE, "TH": ASIA_SE, "VN": ASIA_SE, "MM": ASIA_SE,
    "KH": ASIA_SE, "BN": ASIA_SE, "LA": ASIA_SE,
    "ZA": AFRICA, "NG": AFRICA, "KE": AFRICA, "GH": AFRICA, "ET": AFRICA, "TZ": AFRICA, "UG": AFRICA, "MA": AFRICA,
    "SN": AFRICA, "ZW": AFRICA, "DZ": AFRICA, "TN": AFRICA,
    "BR": LATAM, "AR": LATAM, "CO": LATAM, "CL": LATAM, "PE": LATAM, "VE": LATAM, "EC": LATAM, "BO": LATAM, "UY": LATAM,
    "AU": OCEANIA, "NZ": OCEANIA, "FJ": OCEANIA,
    "INT": INTL,
}

# ccTLD -> country (".co.uk" style second levels are handled by taking the last label)
_TLD_COUNTRY = {k.lower(): k for k in COUNTRY_REGION if k != "INT"}
_TLD_COUNTRY.update({"uk": "GB"})
_OFFICIAL_SUFFIXES = (".gov", ".gov.my", ".gov.uk", ".gov.au", ".gov.sg", ".gov.in", ".go.id", ".go.jp",
                      ".gob.mx", ".gov.br", ".gouv.fr", ".edu", ".ac.uk", ".edu.my", ".ac.id")


def domain_of(url):
    host = (urlparse(str(url or "")).hostname or "").lower()
    return host[4:] if host.startswith("www.") else host


def classify_source(url, country_hint=None):
    """-> {"domain", "country", "region", "type"} for one source URL."""
    host = domain_of(url)
    country, kind = None, None
    labels = host.split(".")
    for i in range(len(labels) - 1):  # most specific match first: news.bbc.co.uk -> bbc.co.uk
        candidate = ".".join(labels[i:])
        if candidate in OUTLETS:
            country, kind = OUTLETS[candidate]
            break
    if country is None:
        if host.endswith(_OFFICIAL_SUFFIXES) or ".gov." in host or host.endswith(".mil"):
            kind = "academic" if (".edu" in host or ".ac." in host) else "official"
        tld = labels[-1] if labels else ""
        country = _TLD_COUNTRY.get(tld)
        if country is None and host.endswith((".gov", ".mil", ".edu")):
            country = "US"
        # "INT" is only trusted from our curated list, never from the model's guess.
        if country is None and isinstance(country_hint, str) and country_hint.upper() in COUNTRY_REGION \
                and country_hint.upper() != "INT":
            country = country_hint.upper()  # the model's own guess, used only when nothing better exists
    return {
        "domain": host,
        "country": country or "??",
        "region": COUNTRY_REGION.get(country or "", "Unknown"),
        "type": kind or "unknown",
    }
