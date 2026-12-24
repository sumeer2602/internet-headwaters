from headwaters import astypes as t


def test_ipinfo_and_pdb_maps():
    assert t.from_ipinfo("isp") == "access"
    assert t.from_ipinfo("") is None
    assert t.from_peeringdb(["Cable/DSL/ISP", "NSP"]) == "transit"
    assert t.from_peeringdb("Educational/Research") == "education"
    assert t.from_peeringdb([]) is None


def test_asdb_map():
    assert t.from_asdb([("Computer and Information Technology", "Internet Service Provider (ISP)")]) == "access"
    assert t.from_asdb([("Computer and Information Technology", "Hosting and Cloud Provider")]) == "hosting"
    assert t.from_asdb([("Education and Research", "Colleges, Universities, and Professional Schools")]) == "education"
    assert t.from_asdb([("Finance and Insurance", "Banks, Credit Card Companies, Mortgage Providers")]) == "enterprise"
    assert t.from_asdb([("Computer and Information Technology", "Other")]) == "other"
    assert t.from_asdb([("Retail Stores, Wholesale, and E-commerce Sites", "Other"),
                        ("Computer and Information Technology", "")]) == "enterprise"
    assert t.from_asdb([]) is None


def test_vote():
    assert t.vote({"peeringdb": "transit", "ipinfo": "access", "asdb": "access"}) == ("transit", False)
    assert t.vote({"peeringdb": None, "ipinfo": "hosting", "asdb": "access"}) == ("hosting", True)
    assert t.vote({"peeringdb": "education", "ipinfo": "education", "asdb": "enterprise"}) == ("education", True)
    assert t.vote({}) == (None, False)
