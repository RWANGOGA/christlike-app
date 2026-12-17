"""Promote (or demote) an existing account to admin from the server shell.

Usage (inside the backend container or a Render shell):
    python make_admin.py you@example.com
    python make_admin.py you@example.com --revoke

This replaces the old ADMIN_EMAILS auto-admin on registration, which let
anyone who registered a listed email first become admin.
"""
import argparse
import sys

from database import SessionLocal
from models import User


def main() -> int:
    parser = argparse.ArgumentParser(description="Grant or revoke admin rights.")
    parser.add_argument("email")
    parser.add_argument("--revoke", action="store_true", help="remove admin rights instead")
    args = parser.parse_args()

    db = SessionLocal()
    try:
        user = db.query(User).filter(User.email == args.email.strip()).first()
        if not user:
            print(f"No account with email {args.email}. Register it first.")
            return 1
        user.is_admin = not args.revoke
        db.commit()
        print(f"{user.username} <{user.email}> is now {'a regular user' if args.revoke else 'an admin'}.")
        return 0
    finally:
        db.close()


if __name__ == "__main__":
    sys.exit(main())
