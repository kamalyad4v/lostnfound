from datetime import datetime, timedelta, timezone
from fastapi.testclient import TestClient

from app.main import app
from app.seed import seed_database

client = TestClient(app)


def test_auth_and_public_redaction():
    seed_database(reset=True)

    # Protected route requires login
    unauth = client.get("/api/auth/me")
    assert unauth.status_code == 401

    # Public found items never expose hidden details
    res = client.get("/api/items?type=found")
    assert res.status_code == 200
    data = res.json()
    assert len(data["items"]) >= 4
    for it in data["items"]:
        assert it["hidden_profile"] is None
        assert it["identifiers"] is None
        assert it["brand"] is None
        assert it["location_text"] is None

    # Signup new user
    signup_res = client.post(
        "/api/auth/signup",
        json={
            "name": "Meera Patel",
            "email": "meera@aurora.edu",
            "password": "Password@123",
            "reg_no": "252U1R1999",
            "department": "CSE",
        },
    )
    assert signup_res.status_code == 201
    assert client.get("/api/auth/me").status_code == 200

    # Logout clears cookie
    client.post("/api/auth/logout")
    assert client.get("/api/auth/me").status_code == 401


def test_full_lost_verify_handover_flow():
    seed_database(reset=True)

    # Log in as Aarav (wallet owner) or new student
    login_res = client.post(
        "/api/auth/login",
        json={"email": "aarav@aurora.edu", "password": "User@12345"},
    )
    assert login_res.status_code == 200

    now = datetime.now(timezone.utc)
    # Create a new lost wallet report similar to demo script
    create_res = client.post(
        "/api/items",
        data={
            "type": "lost",
            "title": "Black Fastrack wallet",
            "category": "wallet",
            "color": "black",
            "brand": "Fastrack",
            "description": "Black Fastrack wallet with scratch near zip and metro card inside",
            "location_node": "LIBRARY",
            "time_from": (now - timedelta(hours=6)).isoformat(),
            "time_to": (now - timedelta(hours=5)).isoformat(),
            "marks": "scratch near zip",
            "contents": "metro card, college ID card",
        },
    )
    assert create_res.status_code == 200
    report_id = create_res.json()["report_id"]

    # TestClient runs BackgroundTasks synchronously before returning
    rep = client.get(f"/api/reports/{report_id}")
    assert rep.status_code == 200
    rep_data = rep.json()
    assert len(rep_data["matches"]) >= 1
    match_id = rep_data["matches"][0]["id"]

    # Start verification
    v_start = client.post(f"/api/matches/{match_id}/verification/start")
    assert v_start.status_code == 200
    questions = v_start.json()["questions"]
    assert any(q["type"] == "decoy" for q in questions)

    # Wrong decoy answer fails and decrements attempts
    bad_answers = [{"id": q["id"], "answer": "yes it has that" if q["type"] == "decoy" else "unknown"} for q in questions]
    fail_res = client.post(f"/api/matches/{match_id}/verification/answer", json={"answers": bad_answers})
    assert fail_res.status_code == 200
    assert fail_res.json()["result"] == "failed"
    assert fail_res.json()["attempts_left"] == 2

    # Correct answers + rejecting decoy passes
    good_answers = []
    for q in questions:
        if q["type"] == "decoy":
            good_answers.append({"id": q["id"], "answer": "No, it does not have that."})
        elif q["type"] == "content":
            good_answers.append({"id": q["id"], "answer": "metro card and college ID card"})
        elif q["type"] == "appearance":
            good_answers.append({"id": q["id"], "answer": "scratch near zip"})
        else:
            good_answers.append({"id": q["id"], "answer": "Aarav Sharma"})

    pass_res = client.post(f"/api/matches/{match_id}/verification/answer", json={"answers": good_answers, "elapsed_seconds": 12.0})
    assert pass_res.status_code == 200
    assert pass_res.json()["result"] == "passed"

    # Fetch handover QR + OTP and choose slot
    ho = client.get(f"/api/matches/{match_id}/handover")
    assert ho.status_code == 200
    ho_data = ho.json()
    assert ho_data["otp_code"]
    assert ho_data["qr_token"].startswith("REUNITE-")

    slot_res = client.post(f"/api/matches/{match_id}/handover/choose-slot", json={"slot": ho_data["slot_options"][0]})
    assert slot_res.status_code == 200

    # Admin confirms handover -> case Closed
    client.post("/api/auth/login", json={"email": "admin@reunite.local", "password": "Admin@12345"})
    adm_res = client.post(
        "/api/admin/handover/confirm",
        json={"match_id": match_id, "otp": ho_data["otp_code"]},
    )
    assert adm_res.status_code == 200
    assert adm_res.json()["match_state"] == "closed"

    stats = client.get("/api/stats").json()
    assert stats["recovered"] >= 1


def test_delete_account_anonymizes():
    seed_database(reset=True)
    client.post("/api/auth/login", json={"email": "ravi@aurora.edu", "password": "User@12345"})
    del_res = client.delete("/api/users/me")
    assert del_res.status_code == 200
    assert client.get("/api/auth/me").status_code == 401
    # Cannot log back in
    login_again = client.post("/api/auth/login", json={"email": "ravi@aurora.edu", "password": "User@12345"})
    assert login_again.status_code == 401
