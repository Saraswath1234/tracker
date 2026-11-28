"""End-to-end API test of DefectTrack against a running backend.

Run it ONLY on a fresh demo database (it creates and changes data):
    python -m app.database.init_db --demo
    uvicorn app.main:app --port 8000          # in another terminal (or set DEFECTTRACK_URL)
    pip install httpx
    python tests/smoke_test.py                 # from the backend folder
"""
import io, os, struct, sys, threading, zlib
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import httpx
from openpyxl import Workbook, load_workbook

B = os.getenv("DEFECTTRACK_URL", "http://localhost:8000")
count = 0
def check(cond, label):
    global count
    if not cond:
        raise SystemExit(f"FAIL: {label}")
    count += 1
    print("  ok -", label)

def login(email, pw):
    r = httpx.post(B + "/api/auth/login", json={"email": email, "password": pw})
    assert r.status_code == 200, f"{email}: {r.text}"
    return httpx.Client(base_url=B, headers={"Authorization": "Bearer " + r.json()["access_token"]}, timeout=30)

def unread(c, kind=None):
    items = c.get("/api/notifications?limit=100").json()["items"]
    return [n for n in items if not n["is_read"] and (kind is None or n["type"] == kind)]

admin = login("admin@defecttrack.local", "Admin@123")
lead = login("lead@defecttrack.local", "ChangeMe123!")
varsha, sivasri = login("varsha_eswaran@iitmpravartak.net", "Tester@123"), login("sivasrigananapathi.sundaram@iitmpravartak.net", "Tester@123")
dev1, dev2 = login("developer@cag", "Developer@123"), login("developer@cag", "Developer@123")

lk = lead.get("/api/lookups").json()
pri = {p["name"]: p["id"] for p in lk["priorities"]}
st = {s["code"]: s["id"] for s in lk["statuses"]}
cag = next(p for p in lead.get("/api/projects").json() if p["code"] == "CAG")

print("Team and tester names")
names = varsha.get("/api/defects/tester-names").json()
check(all(n in names for n in ["Varsha Eswaran", "Sivasrigananapathi Sundaram", "Saraswathi Karunanidhi", "Akilesh Thankathurai", "Sakthibalaji M", "Sree Gousalya V"]), "all tester names offered")
check(all(n in [t["full_name"] for t in cag["testers"]] for n in ["Varsha Eswaran", "Sree Gousalya V"]), "testers are members of projects")
check("ADMIN" in [r["code"] for r in lk["roles"]], "Admin role exists")

print("Create defect with typed module, developer and tester")
base = dict(project_id=cag["id"], summary="Login fails on Safari", description="Nothing happens",
            environment="QA", priority_id=pri["High"])
r = varsha.post("/api/defects", json=base | {"module_name": ""})
check(r.status_code == 422 and any(e["loc"][-1] == "module_name" for e in r.json()["detail"]), "module is required")
r = varsha.post("/api/defects", json=base | {"module_name": "Checkout Flow", "developer_name": "Ravi (contractor)"})
d = r.json()
check(r.status_code == 201 and d["defect_code"] == "CAG-DEF-001", "created CAG-DEF-001 with project prefix")
check(d["module_name"] == "Checkout Flow" and d["developer_name"] == "Ravi (contractor)", "free-text module and developer saved")
check(d["tester_name"] == "Varsha Eswaran" and d["assigned_tester"]["full_name"] == "Varsha Eswaran", "tester defaults to creator and links to her account")
r = lead.post("/api/defects", json=base | {"module_name": "login", "developer_name": "cag developer", "tester_name": "sree gousalya v"})
d2 = r.json()
check(d2["module_name"] == "Login", "typed module matches project module (case-insensitive)")
check(d2["assigned_developer"]["full_name"] == "CAG Developer" and d2["tester_name"] == "Sree Gousalya V", "typed names link to accounts")
r = lead.post("/api/defects", json=base | {"module_name": "Login"})
check(r.status_code == 422 and any(e["loc"][-1] == "tester_name" for e in r.json()["detail"]), "tester name required when a lead logs it")

print("Notifications end to end")
check(any(n["defect_id"] == d2["id"] for n in unread(dev1, "defect_assigned")), "developer notified when assigned by name")
check(any(n["defect_id"] == d["id"] for n in unread(dev2, "defect_created")), "concurrent developer sessions see project defect notifications")
sree = login("sreegousalya.v@iitmpravartak.net", "Tester@123")
check(any(n["defect_id"] == d2["id"] for n in unread(sree, "defect_assigned")), "tester notified when named")
check(any(n["defect_id"] == d["id"] for n in unread(lead, "defect_created")), "test lead notified of new defect")
check(any(n["defect_id"] == d["id"] for n in unread(admin, "defect_created")), "admin notified of new defect")
check(not any(n["defect_id"] == d["id"] for n in unread(varsha)), "creator not notified of own action")
did = d2["id"]
r = dev1.post(f"/api/defects/{did}/transition", json={"to_status_id": st["READY_FOR_RETEST"], "comment": "Fixed"})
check(r.status_code == 200 and r.json()["status"]["code"] == "READY_FOR_RETEST", "developer → Ready for Retest")
check(any(n["defect_id"] == did for n in unread(sree, "ready_for_retest")), "tester notified: ready for retest")
sree.post(f"/api/defects/{did}/retest", json={"result": "FAIL", "comments": "Still broken"})
check(any(n["defect_id"] == did for n in unread(dev1, "retest_failed")), "developer notified: retest failed")
dev2.post(f"/api/defects/{did}/comments", json={"body": "Looking again"})
check(any(n["defect_id"] == did for n in unread(sree, "comment_added")), "tester notified of comment")
# Unlinked (typed) developer → shared developer and leads both hear about the failed retest
lead.post(f"/api/defects/{d['id']}/transition", json={"to_status_id": st["READY_FOR_RETEST"], "comment": "Fixed by Ravi"})
check(any(n["defect_id"] == d["id"] for n in unread(varsha, "ready_for_retest")), "tester notified when lead marks fixed")
varsha.post(f"/api/defects/{d['id']}/retest", json={"result": "FAIL", "comments": "No"})
check(any(n["defect_id"] == d["id"] for n in unread(admin, "retest_failed")), "leads notified when typed developer has no account")
nid = unread(sree)[0]["id"]
sree.post(f"/api/notifications/{nid}/read")
check(all(n["id"] != nid for n in unread(sree)), "mark one as read")
sree.post("/api/notifications/read-all")
check(sree.get("/api/notifications").json()["unread_count"] == 0, "mark all as read")

print("Edits")
r = lead.patch(f"/api/defects/{d['id']}", json={"module_name": "Payments", "developer_name": "Karthik Iyer", "tester_name": "Akilesh Thankathurai"})
dd = r.json()
check(r.status_code == 200 and dd["developer_name"] == "Karthik Iyer" and dd["tester_name"] == "Akilesh Thankathurai", "names edited")
check(sum(h["action"] == "ASSIGNMENT_CHANGED" for h in dd["history"]) >= 4, "assignment changes in history")
check(any(n["defect_id"] == d["id"] for n in unread(dev2, "defect_assigned")), "shared developer notified when developer name updated")
check(dev1.patch(f"/api/defects/{did}", json={"summary": "x"}).status_code == 403, "developer can't edit content")

print("Concurrency-safe IDs")
codes, lock = [], threading.Lock()
def make(i):
    c = login("sivasrigananapathi.sundaram@iitmpravartak.net", "Tester@123")
    rr = c.post("/api/defects", json=base | {"module_name": "Login", "summary": f"Parallel {i}", "priority_id": pri["Low"]})
    with lock: codes.append(rr.json()["defect_code"])
ts = [threading.Thread(target=make, args=(i,)) for i in range(10)]
[t.start() for t in ts]; [t.join() for t in ts]
check(sorted(codes) == [f"CAG-DEF-{n:03d}" for n in range(3, 13)], "10 parallel creates got unique sequential IDs")

print("Admin deletion")
victim = lead.get("/api/defects?search=Parallel 1&page_size=5").json()["items"][0]
for who, c in (("tester", varsha), ("developer", dev1), ("test lead", lead)):
    check(c.delete(f"/api/defects/{victim['id']}").status_code == 403, f"{who} can't delete (server-side)")
check(lead.get(f"/api/defects/{victim['id']}").json()["permissions"]["can_delete"] is False, "lead sees no delete permission")
check(admin.get(f"/api/defects/{victim['id']}").json()["permissions"]["can_delete"] is True, "admin has delete permission")
check(admin.delete(f"/api/defects/{victim['id']}").status_code == 200, "admin soft-deletes defect")
check(lead.get(f"/api/defects/{victim['id']}").status_code == 404, "deleted defect hidden")
dl = admin.get("/api/defects/deleted").json()
check(dl[0]["defect_code"] == victim["defect_code"] and dl[0]["deleted_by"]["full_name"] == "Admin", "deleted list shows who deleted")
act = lead.get("/api/activity?action=DELETED").json()
check(act["total"] == 1 and act["items"][0]["actor"]["full_name"] == "Admin" and act["items"][0]["defect"]["is_deleted"], "deletion in Activity History")
check(lead.post(f"/api/defects/{victim['id']}/restore").status_code == 403, "lead can't restore")
check(admin.post(f"/api/defects/{victim['id']}/restore").status_code == 200, "admin restores defect")
check(lead.get(f"/api/defects/{victim['id']}").status_code == 200 and lead.get("/api/activity?action=RESTORED").json()["total"] == 1, "restored and logged")
cid = lead.get(f"/api/defects/{did}").json()["comments"][0]["id"]
check(lead.delete(f"/api/comments/{cid}").status_code == 403, "lead can't delete comments")
check(admin.delete(f"/api/comments/{cid}").status_code == 200, "admin deletes comment")
check(all(c["id"] != cid for c in lead.get(f"/api/defects/{did}").json()["comments"]), "comment hidden")
check(lead.get("/api/activity?action=COMMENT_DELETED").json()["total"] == 1, "comment deletion logged")
def png():
    raw = b"\x00\xff\x00\x00"
    ch = lambda t, x: struct.pack(">I", len(x)) + t + x + struct.pack(">I", zlib.crc32(t + x))
    return b"\x89PNG\r\n\x1a\n" + ch(b"IHDR", struct.pack(">IIBBBBB", 1, 1, 8, 2, 0, 0, 0)) + ch(b"IDAT", zlib.compress(raw)) + ch(b"IEND", b"")
aid = varsha.post(f"/api/defects/{d['id']}/attachments", files=[("files", ("s.png", png(), "image/png"))]).json()[0]["id"]
check(sivasri.delete(f"/api/attachments/{aid}").status_code == 403, "other tester can't delete screenshot")
check(varsha.delete(f"/api/attachments/{aid}").status_code == 200 and lead.get(f"/api/attachments/{aid}").status_code == 404, "uploader removes screenshot (soft)")

print("Projects")
r = lead.post("/api/projects", json={"name": "Vendor Portal", "code": "VPT", "modules": ["Invoices"], "tester_ids": [], "developer_ids": []})
vpt = r.json()
lead.post("/api/defects", json=base | {"project_id": vpt["id"], "module_name": "Invoices", "tester_name": "Varsha"})
check(lead.get(f"/api/defects?project_id={vpt['id']}").json()["items"][0]["defect_code"] == "VPT-DEF-001", "new project gets its own prefix")
check(lead.delete(f"/api/projects/{vpt['id']}").status_code == 403, "lead can't delete project")
check(admin.delete(f"/api/projects/{vpt['id']}").status_code == 200, "admin soft-deletes project")
check(all(p["code"] != "VPT" for p in lead.get("/api/projects").json()) and lead.get("/api/dashboard").json()["summary"]["total"] == 12, "project and its defects hidden")
check(lead.post("/api/projects", json={"name": "Other", "code": "VPT"}).status_code == 409, "deleted project's prefix stays reserved")
check(lead.get("/api/activity?action=PROJECT_DELETED").json()["items"][0]["project"]["code"] == "VPT", "project deletion in Activity History")
admin.post(f"/api/projects/{vpt['id']}/restore")
check(lead.get("/api/dashboard").json()["summary"]["total"] == 13, "project restored with its defects")

print("Dashboard and reports")
dash = lead.get("/api/dashboard").json()
by = {s["code"]: s["count"] for s in dash["statuses"]}
check(dash["overall"]["total"] == 13 and dash["overall"]["active"] + dash["overall"]["closed"] == 13, "overall summary from database")
check(by["OPEN"] == 13, f"status counts {by}")
check([p["name"] for p in dash["priorities"]] == ["High", "Medium", "Low"] and sum(p["count"] for p in dash["priorities"]) == 13, "priority counts")
check("developers" not in dash, "developer chart data removed")
rep = lead.get("/api/reports").json()
devs = {r["name"]: r["total"] for r in rep["by_developer"]}
check(devs.get("CAG Developer") == 11 and devs.get("VPT Developer") == 1 and devs.get("Karthik Iyer") == 1, f"developer-wise by name {devs}")
testers = {r["name"]: r for r in rep["by_tester"]}
check(testers["Sree Gousalya V"]["retests_failed"] == 1 and testers["Akilesh Thankathurai"]["assigned"] == 1, "tester-wise by name")
wb = load_workbook(io.BytesIO(lead.get("/api/reports/export").content))
check(wb["All Defects"]["G1"].value == "Developer" and wb["All Defects"].max_row == 14, "Excel report with typed names")
check(lead.get("/api/defects?module=pay").json()["total"] == 1 and lead.get("/api/defects?tester=sree").json()["total"] == 1, "text filters")

print("Excel import")
wbi = Workbook(); ws = wbi.active; ws.title = "Defects"
ws.append(["Project Code", "Module", "Summary", "Description",
           "Priority", "Environment", "Application URL", "Developer Name", "Tester Name"])
ws.append(["GRM", "Barcode scan", "Qty rounding", "d", "Medium", "UAT", "", "Outside Dev", "Saraswathi"])
buf = io.BytesIO(); wbi.save(buf)
r = lead.post("/api/defects/import", files={"file": ("d.xlsx", buf.getvalue())}).json()
check(r["created"] == 1 and r["codes"] == ["GRM-DEF-001"], "import with typed module/developer/tester")

print("Roles")
roles = {r["code"]: r["id"] for r in lk["roles"]}
check(lead.post("/api/users", json={"full_name": "Xavier", "email": "x@corp.local", "role_id": roles["ADMIN"], "password": "Password1"}).status_code == 403, "lead can't create admins")
check(admin.post("/api/users", json={"full_name": "Second Admin", "email": "a2@corp.local", "role_id": roles["ADMIN"], "password": "Password1"}).status_code == 201, "admin can create admins")
cfg = admin.get("/api/settings").json()
adm = next(r for r in cfg["roles"] if r["code"] == "ADMIN")
check(admin.put(f"/api/settings/roles/{adm['id']}/permissions", json={"permissions": ["reports.view"]}).status_code == 409, "admin can't lock themselves out")
print(f"\nALL {count} CHECKS PASSED")
