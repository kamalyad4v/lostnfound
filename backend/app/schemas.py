from datetime import datetime
from typing import Any
from pydantic import BaseModel, ConfigDict, Field


EMAIL_REGEX = r"^[^@\s]+@[^@\s]+\.[^@\s]+$"


class SignupRequest(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    email: str = Field(pattern=EMAIL_REGEX, max_length=255)
    password: str = Field(min_length=8, max_length=128)
    reg_no: str | None = Field(default=None, max_length=64)
    department: str | None = Field(default=None, max_length=120)


class LoginRequest(BaseModel):
    email: str = Field(pattern=EMAIL_REGEX, max_length=255)
    password: str = Field(min_length=1, max_length=128)


class UserPublic(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    name: str
    email: str
    role: str
    reg_no: str | None = None
    department: str | None = None
    phone: str | None = None
    avatar_url: str | None = None
    bio: str | None = None
    notif_inapp: bool
    notif_email: bool
    trust_score: float
    created_at: datetime


class UserUpdateRequest(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=120)
    reg_no: str | None = Field(default=None, max_length=64)
    department: str | None = Field(default=None, max_length=120)
    phone: str | None = Field(default=None, max_length=32)
    bio: str | None = Field(default=None, max_length=500)
    notif_inapp: bool | None = None
    notif_email: bool | None = None


class PasswordChangeRequest(BaseModel):
    current_password: str
    new_password: str = Field(min_length=8, max_length=128)


class ItemOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    type: str
    user_id: str | None = None
    is_owner: bool = False
    status: str
    title: str
    category: str
    color: str | None = None
    brand: str | None = None
    description: str
    location_node: str
    location_text: str | None = None
    time_from: datetime | None = None
    time_to: datetime | None = None
    found_at: datetime | None = None
    value_tier: str
    public_profile: dict[str, Any]
    hidden_profile: dict[str, Any] | None = None
    identifiers: list[dict[str, Any]] | None = None
    photos: list[str]
    photo_public: bool
    sensitive_photo: bool
    item_holder: str | None = None
    best_match_confidence: float | None = None
    created_at: datetime
    updated_at: datetime


class ItemUpdateRequest(BaseModel):
    title: str | None = Field(default=None, min_length=2, max_length=200)
    description: str | None = Field(default=None, min_length=4, max_length=2000)
    color: str | None = None
    brand: str | None = None
    location_node: str | None = None
    location_text: str | None = None
    photo_public: bool | None = None


class MatchSummaryOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    lost_item_id: str | None = None
    found_item_id: str
    claimant_id: str | None = None
    final_score: float | None = None
    confidence: float | None = None
    tier: str
    state: str
    signal_vector: dict[str, Any]
    explanation: str
    risk_score: float
    risk_flags: list[str]
    decision_rationale: str
    config_version: str
    created_at: datetime
    updated_at: datetime
    lost_item: ItemOut | None = None
    found_item: ItemOut | None = None


class VerificationQuestionPublic(BaseModel):
    id: str
    type: str
    question: str


class VerificationStartResponse(BaseModel):
    verification_id: str
    match_id: str
    attempts_left: int
    locked_until: datetime | None = None
    result: str
    questions: list[VerificationQuestionPublic]


class VerificationAnswerItem(BaseModel):
    id: str
    answer: str = Field(max_length=1000)


class VerificationAnswerRequest(BaseModel):
    answers: list[VerificationAnswerItem]
    elapsed_seconds: float | None = None


class VerificationAnswerResponse(BaseModel):
    trust_score: float
    result: str
    attempts_left: int
    locked_until: datetime | None = None
    next: str
    grades: list[dict[str, Any]]
    clarifying_question: VerificationQuestionPublic | None = None
    match_state: str


class HandoverOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    match_id: str
    location: str
    slot_options: list[str]
    chosen_slot: str | None = None
    qr_token: str
    otp_code: str | None = None
    instructions: str
    holder_confirmed: bool
    owner_confirmed: bool
    completed_at: datetime | None = None


class ChooseSlotRequest(BaseModel):
    slot: str = Field(min_length=3, max_length=120)


class AdminDecisionRequest(BaseModel):
    decision: str = Field(pattern="^(approve|reject)$")
    reason: str = Field(min_length=3, max_length=500)


class AdminHandoverConfirmRequest(BaseModel):
    match_id: str | None = None
    qr_token: str | None = None
    otp: str | None = None


class NotificationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    user_id: str
    type: str
    title: str
    body: str
    link: str | None = None
    read: bool
    created_at: datetime


class StatsOut(BaseModel):
    reported: int
    matched: int
    recovered: int
    avg_minutes_to_match: float
    mock_mode: bool
