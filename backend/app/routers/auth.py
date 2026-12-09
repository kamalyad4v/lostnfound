from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.audit import write_audit_log
from app.db import get_db
from app.deps import get_current_user, get_optional_user
from app.models import User
from app.schemas import LoginRequest, SignupRequest, UserPublic
from app.security import (
    clear_auth_cookie,
    client_ip,
    create_access_token,
    hash_password,
    rate_limiter,
    set_auth_cookie,
    verify_password,
)

router = APIRouter(prefix="/api/auth", tags=["auth"])


@router.post("/signup", response_model=UserPublic, status_code=status.HTTP_201_CREATED)
def signup(
    payload: SignupRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
) -> User:
    rate_limiter.check(f"auth:signup:{client_ip(request)}", limit=5, window_seconds=60)
    email = payload.email.strip().lower()
    existing = db.scalar(select(User).where(User.email == email))
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "error": {
                    "code": "EMAIL_EXISTS",
                    "message": "An account with this email already exists.",
                }
            },
        )
    user = User(
        name=payload.name.strip(),
        email=email,
        password_hash=hash_password(payload.password),
        role="user",
        reg_no=payload.reg_no.strip() if payload.reg_no else None,
        department=payload.department.strip() if payload.department else None,
    )
    db.add(user)
    db.flush()
    write_audit_log(
        db,
        entity="user",
        entity_id=user.id,
        actor=user.id,
        action="user.signup",
        after={"email": user.email, "role": user.role},
    )
    db.commit()
    db.refresh(user)

    token = create_access_token(user.id, user.role)
    set_auth_cookie(response, token)
    return user


@router.post("/login", response_model=UserPublic)
def login(
    payload: LoginRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
) -> User:
    rate_limiter.check(f"auth:login:{client_ip(request)}", limit=5, window_seconds=60)
    email = payload.email.strip().lower()
    user = db.scalar(select(User).where(User.email == email))
    if not user or user.is_deleted or not verify_password(payload.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={
                "error": {
                    "code": "INVALID_CREDENTIALS",
                    "message": "Invalid email or password.",
                }
            },
        )
    token = create_access_token(user.id, user.role)
    set_auth_cookie(response, token)
    write_audit_log(
        db,
        entity="user",
        entity_id=user.id,
        actor=user.id,
        action="user.login",
    )
    db.commit()
    db.refresh(user)
    return user


@router.post("/logout")
def logout(response: Response) -> dict[str, bool]:
    clear_auth_cookie(response)
    return {"ok": True}


@router.get("/me", response_model=UserPublic)
def me(current_user: User = Depends(get_current_user)) -> User:
    return current_user


@router.get("/session")
def session(current_user: User | None = Depends(get_optional_user)) -> dict[str, UserPublic | None]:
    return {"user": UserPublic.model_validate(current_user) if current_user else None}
