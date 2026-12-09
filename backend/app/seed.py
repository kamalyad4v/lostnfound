import asyncio
from datetime import datetime, timedelta, timezone

from sqlalchemy import select

from app.ai.gemini_client import gemini_client
from app.ai.mock_client import mock_embed_image
from app.ai.pipeline import execute_pipeline_for_item
from app.config import get_settings
from app.db import SessionLocal, init_db
from app.models import Item, User
from app.security import hash_password
from app.storage import generate_seed_illustration


def seed_database(*, reset: bool = False) -> None:
    """Populate database with 3 normal users, 1 admin, and 12 campus items (4 pairs + 4 distractors)."""
    from app.db import Base, ddl_engine

    if reset:
        Base.metadata.drop_all(bind=ddl_engine)
    init_db()

    db = SessionLocal()
    try:
        existing_admin = db.scalar(select(User).where(User.email == "admin@reunite.local"))
        if existing_admin and not reset:
            print("Database already seeded.")
            return

        now = datetime.now(timezone.utc)
        old_created = now - timedelta(days=30)

        users_spec = [
            {
                "name": "Aarav Sharma",
                "email": "aarav@aurora.edu",
                "password": "User@12345",
                "role": "user",
                "reg_no": "252U1R1042",
                "department": "Computer Science",
                "bio": "3rd year CSE student, AI & Robotics Club.",
            },
            {
                "name": "Diya Nair",
                "email": "diya@aurora.edu",
                "password": "User@12345",
                "role": "user",
                "reg_no": "252U1R1088",
                "department": "Electronics",
                "bio": "ECE student & Library volunteer.",
            },
            {
                "name": "Ravi Teja",
                "email": "ravi@aurora.edu",
                "password": "User@12345",
                "role": "user",
                "reg_no": "252U1R1120",
                "department": "Mechanical",
                "bio": "Mechanical Engineering, Block C.",
            },
            {
                "name": "Campus Security Desk",
                "email": "admin@reunite.local",
                "password": "Admin@12345",
                "role": "admin",
                "reg_no": "SEC-001",
                "department": "Campus Security",
                "bio": "Aurora University Central Security & Lost Property Desk.",
            },
        ]

        users: dict[str, User] = {}
        for u in users_spec:
            user = User(
                name=u["name"],
                email=u["email"],
                password_hash=hash_password(u["password"]),
                role=u["role"],
                reg_no=u["reg_no"],
                department=u["department"],
                bio=u["bio"],
                created_at=old_created,
            )
            db.add(user)
            db.flush()
            users[u["email"]] = user

        # Generate clean category illustrations
        imgs = {
            "wallet_lost": generate_seed_illustration("wallet_lost.png", "Black Fastrack Wallet", "wallet", "#1F2937", "#F2A541", "WALLET • BLACK"),
            "wallet_found": generate_seed_illustration("wallet_found.png", "Black Leather Wallet", "wallet", "#111827", "#0E7C86", "FOUND • LIBRARY 2F"),
            "earphones_lost": generate_seed_illustration("earphones_lost.png", "White boAt Earphone Case", "earphones", "#F8FAFC", "#2563EB", "EARPHONES • WHITE"),
            "earphones_found": generate_seed_illustration("earphones_found.png", "White Earbuds Case", "earphones", "#F1F5F9", "#0E7C86", "FOUND • CANTEEN"),
            "calc_lost": generate_seed_illustration("calc_lost.png", "Casio fx-991EX", "calculator", "#334155", "#F2A541", "CALCULATOR • RAVI"),
            "calc_found": generate_seed_illustration("calc_found.png", "Scientific Calculator", "calculator", "#1E293B", "#0E7C86", "FOUND • BLOCK C"),
            "bag_lost": generate_seed_illustration("bag_lost.png", "Navy HP Backpack", "bag", "#1E3A8A", "#DC2626", "BACKPACK • NAVY"),
            "bag_found": generate_seed_illustration("bag_found.png", "Dark Blue Backpack", "bag", "#172554", "#DC2626", "FOUND • LAB BLOCK"),
            "bottle_lost": generate_seed_illustration("bottle_lost.png", "Red Steel Bottle", "bottle", "#DC2626", "#F2A541", "BOTTLE • RED"),
            "hoodie_lost": generate_seed_illustration("hoodie_lost.png", "Grey Hoodie", "clothing", "#64748B", "#14213D", "HOODIE • GREY"),
            "keys_found": generate_seed_illustration("keys_found.png", "Hyundai Car Keys", "keys", "#334155", "#0E7C86", "FOUND • PARKING"),
            "charger_found": generate_seed_illustration("charger_found.png", "Silver Laptop Charger", "charger", "#94A3B8", "#0E7C86", "FOUND • BLOCK A"),
        }

        items_spec = [
            # Pair 1: Wallet (Library)
            {
                "type": "lost",
                "user": users["aarav@aurora.edu"],
                "title": "Black Fastrack Wallet",
                "category": "wallet",
                "color": "black",
                "brand": "Fastrack",
                "description": "Black leather Fastrack bifold wallet with a small scratch near the zip. Contains college ID card and metro card.",
                "location_node": "LIBRARY",
                "location_text": "1st Floor Reading Room",
                "time_from": now - timedelta(hours=6),
                "time_to": now - timedelta(hours=5),
                "value_tier": "medium",
                "marks": ["scratch near zip"],
                "contents": ["college ID card", "metro card"],
                "identifiers": [{"kind": "name", "value": "AARAV SHARMA"}],
                "photo": imgs["wallet_lost"],
            },
            {
                "type": "found",
                "user": users["diya@aurora.edu"],
                "title": "Black Leather Bifold Wallet",
                "category": "wallet",
                "color": "black",
                "brand": "Fastrack",
                "description": "Found a black leather bifold wallet on Library 2F table with a metro card inside and a scratch near the zip.",
                "location_node": "LIBRARY",
                "location_text": "Library 2nd Floor quiet zone",
                "found_at": now - timedelta(hours=4, minutes=30),
                "value_tier": "medium",
                "marks": ["scratch near zip"],
                "contents": ["metro card", "college ID card"],
                "identifiers": [{"kind": "name", "value": "AARAV SHARMA"}],
                "photo": imgs["wallet_found"],
                "item_holder": "security_desk",
            },
            # Pair 2: Earphones (Canteen)
            {
                "type": "lost",
                "user": users["ravi@aurora.edu"],
                "title": "White boAt Earphone Case",
                "category": "earphones",
                "color": "white",
                "brand": "boAt",
                "description": "White boAt wireless earphone charging case with a small blue sticker on the lid.",
                "location_node": "CANTEEN",
                "location_text": "Near beverage counter",
                "time_from": now - timedelta(hours=10),
                "time_to": now - timedelta(hours=9),
                "value_tier": "medium",
                "marks": ["small blue sticker"],
                "contents": ["both earbuds inside"],
                "identifiers": [],
                "photo": imgs["earphones_lost"],
            },
            {
                "type": "found",
                "user": users["diya@aurora.edu"],
                "title": "White Earbuds Case",
                "category": "earphones",
                "color": "white",
                "brand": "boAt",
                "description": "White boAt earbuds charging case found by the Canteen main block tables with a small blue sticker.",
                "location_node": "CANTEEN",
                "location_text": "Main block courtyard bench",
                "found_at": now - timedelta(hours=8),
                "value_tier": "medium",
                "marks": ["small blue sticker"],
                "contents": ["left and right earbuds"],
                "identifiers": [],
                "photo": imgs["earphones_found"],
                "item_holder": "finder",
            },
            # Pair 3: Calculator (Block C)
            {
                "type": "lost",
                "user": users["ravi@aurora.edu"],
                "title": "Casio fx-991EX Calculator",
                "category": "calculator",
                "color": "black",
                "brand": "Casio",
                "description": "Black Casio fx-991EX scientific calculator with 'RAVI' engraved on the back cover.",
                "location_node": "BLK-C",
                "location_text": "Room C-204",
                "time_from": now - timedelta(hours=16),
                "time_to": now - timedelta(hours=14),
                "value_tier": "high",
                "marks": ["initials scratched on back"],
                "contents": ["slide-on cover"],
                "identifiers": [{"kind": "name", "value": "RAVI"}],
                "photo": imgs["calc_lost"],
            },
            {
                "type": "found",
                "user": users["aarav@aurora.edu"],
                "title": "Scientific Calculator",
                "category": "calculator",
                "color": "black",
                "brand": "Casio",
                "description": "Found a Casio fx-991EX scientific calculator in Block C corridor with initials RAVI scratched on the back.",
                "location_node": "BLK-C",
                "location_text": "2nd floor corridor bench",
                "found_at": now - timedelta(hours=13),
                "value_tier": "high",
                "marks": ["initials scratched on back"],
                "contents": ["plastic cover"],
                "identifiers": [{"kind": "name", "value": "RAVI"}],
                "photo": imgs["calc_found"],
                "item_holder": "security_desk",
            },
            # Pair 4: Backpack (Lab Block)
            {
                "type": "lost",
                "user": users["diya@aurora.edu"],
                "title": "Navy HP Backpack",
                "category": "bag",
                "color": "navy",
                "brand": "HP",
                "description": "Navy blue HP laptop backpack with a bright red zipper pull and a laptop charger inside.",
                "location_node": "LAB-BLK",
                "location_text": "AI Lab 3",
                "time_from": now - timedelta(hours=18),
                "time_to": now - timedelta(hours=17),
                "value_tier": "medium",
                "marks": ["red zipper pull"],
                "contents": ["laptop charger", "spiral notebook"],
                "identifiers": [],
                "photo": imgs["bag_lost"],
            },
            {
                "type": "found",
                "user": users["aarav@aurora.edu"],
                "title": "Dark Blue Backpack",
                "category": "bag",
                "color": "navy",
                "brand": "HP",
                "description": "Dark blue HP backpack left outside Lab Block with a red zipper pull and a charger inside.",
                "location_node": "LAB-BLK",
                "location_text": "Lab Block lobby",
                "found_at": now - timedelta(hours=16),
                "value_tier": "medium",
                "marks": ["red zipper pull"],
                "contents": ["charger inside", "notebook"],
                "identifiers": [],
                "photo": imgs["bag_found"],
                "item_holder": "security_desk",
            },
            # 4 Distractors
            {
                "type": "lost",
                "user": users["aarav@aurora.edu"],
                "title": "Red Steel Water Bottle",
                "category": "bottle",
                "color": "red",
                "brand": "Milton",
                "description": "Insulated red stainless steel water bottle lost near Sports Ground.",
                "location_node": "SPORTS",
                "location_text": "Cricket pavilion steps",
                "time_from": now - timedelta(hours=12),
                "time_to": now - timedelta(hours=11),
                "value_tier": "low",
                "marks": ["small dent at base"],
                "contents": [],
                "identifiers": [],
                "photo": imgs["bottle_lost"],
            },
            {
                "type": "lost",
                "user": users["diya@aurora.edu"],
                "title": "Grey Pullover Hoodie",
                "category": "clothing",
                "color": "grey",
                "brand": "Nike",
                "description": "Heather grey cotton hoodie left in Hostel common room.",
                "location_node": "HOSTEL",
                "location_text": "Block 2 lounge",
                "time_from": now - timedelta(hours=20),
                "time_to": now - timedelta(hours=19),
                "value_tier": "low",
                "marks": ["missing drawstring tip"],
                "contents": [],
                "identifiers": [],
                "photo": imgs["hoodie_lost"],
            },
            {
                "type": "found",
                "user": users["ravi@aurora.edu"],
                "title": "Car Keys with Hyundai Fob",
                "category": "keys",
                "color": "black",
                "brand": "Hyundai",
                "description": "Found car keys with a black Hyundai key fob and brass house key near Parking.",
                "location_node": "PARKING",
                "location_text": "Two-wheeler bay",
                "found_at": now - timedelta(hours=7),
                "value_tier": "high",
                "marks": ["brass house key attached"],
                "contents": [],
                "identifiers": [],
                "photo": imgs["keys_found"],
                "item_holder": "security_desk",
            },
            {
                "type": "found",
                "user": users["aarav@aurora.edu"],
                "title": "Silver Laptop Charger",
                "category": "charger",
                "color": "silver",
                "brand": "Dell",
                "description": "Silver 65W USB-C laptop power adapter found in Block A.",
                "location_node": "BLK-A",
                "location_text": "Lecture hall A-101",
                "found_at": now - timedelta(hours=5),
                "value_tier": "medium",
                "marks": ["velcro cable tie"],
                "contents": [],
                "identifiers": [],
                "photo": imgs["charger_found"],
                "item_holder": "security_desk",
            },
        ]

        created_items: list[Item] = []

        async def _compute_all_embeddings() -> list[list[float]]:
            tasks = []
            for spec in items_spec:
                emb_str = " ".join(
                    [
                        spec["title"],
                        spec["category"],
                        spec["color"],
                        spec["brand"],
                        spec["description"],
                        " ".join(spec["marks"]),
                        " ".join(spec["contents"]),
                    ]
                )
                tasks.append(gemini_client.embed_text(emb_str))
            return await asyncio.gather(*tasks)

        embeddings = asyncio.run(_compute_all_embeddings())

        for spec, emb_vec in zip(items_spec, embeddings):
            is_lost = spec["type"] == "lost"
            pub = {
                "category": spec["category"],
                "color": spec["color"],
                "location_node": spec["location_node"],
                "public_title": f"{spec['color'].title()} {spec['category'].replace('_', ' ').title()}",
                "public_description": f"A {spec['color']} {spec['category'].replace('_', ' ')} {'lost' if is_lost else 'found'} near {spec['location_node']}.",
                "value_tier": spec["value_tier"],
            }
            hid = {
                "brand": spec["brand"],
                "marks": spec["marks"],
                "contents": spec["contents"],
                "identifiers": spec["identifiers"],
            }
            item = Item(
                type=spec["type"],
                user_id=spec["user"].id,
                status="open",
                title=spec["title"],
                category=spec["category"],
                color=spec["color"],
                brand=spec["brand"],
                description=spec["description"],
                location_node=spec["location_node"],
                location_text=spec["location_text"],
                time_from=spec.get("time_from"),
                time_to=spec.get("time_to"),
                found_at=spec.get("found_at"),
                value_tier=spec["value_tier"],
                public_profile=pub,
                hidden_profile=hid,
                identifiers=spec["identifiers"],
                photos=[spec["photo"]],
                photo_public=True,
                sensitive_photo=False,
                item_holder=spec.get("item_holder"),
                embedding_text=emb_vec,
                embedding_image=mock_embed_image([spec["photo"]], f"{spec['category']} {spec['color']}"),
            )
            db.add(item)
            db.flush()
            created_items.append(item)

        db.commit()
        lost_ids = [it.id for it in created_items if it.type == "lost"]
        db.close()

        async def _run_seed_pipelines() -> None:
            s = get_settings()
            prev_mock = s.LOST_AND_FOUND_MOCK
            s.LOST_AND_FOUND_MOCK = True
            try:
                for lid in lost_ids:
                    await execute_pipeline_for_item(lid, emit_trace=False)
            finally:
                s.LOST_AND_FOUND_MOCK = prev_mock

        # Run matching pipeline on seeded lost items so initial matches exist on startup
        asyncio.run(_run_seed_pipelines())

        print(f"Seeded {len(users)} users and {len(created_items)} items successfully.")
    finally:
        db.close()


if __name__ == "__main__":
    seed_database(reset=True)
