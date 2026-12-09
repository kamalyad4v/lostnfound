export interface User {
  id: string;
  name: string;
  email: string;
  role: "user" | "admin";
  reg_no?: string | null;
  department?: string | null;
  phone?: string | null;
  avatar_url?: string | null;
  bio?: string | null;
  notif_inapp: boolean;
  notif_email: boolean;
  trust_score: number;
  created_at: string;
}

export interface ItemIdentifier {
  kind: string;
  value: string;
}

export interface Item {
  id: string;
  type: "lost" | "found";
  user_id?: string | null;
  is_owner: boolean;
  status: string;
  title: string;
  category: string;
  color?: string | null;
  brand?: string | null;
  description: string;
  location_node: string;
  location_text?: string | null;
  time_from?: string | null;
  time_to?: string | null;
  found_at?: string | null;
  value_tier: "low" | "medium" | "high";
  public_profile: Record<string, unknown>;
  hidden_profile?: Record<string, unknown> | null;
  identifiers?: ItemIdentifier[] | null;
  photos: string[];
  photo_public: boolean;
  sensitive_photo: boolean;
  item_holder?: string | null;
  best_match_confidence?: number | null;
  created_at: string;
  updated_at: string;
}

export interface SignalEntry {
  score: number | null;
  reason: string;
  available: boolean;
}

export interface Handover {
  id: string;
  match_id?: string;
  location: string;
  slot_options: string[];
  chosen_slot?: string | null;
  qr_token: string | null;
  otp_code?: string | null;
  has_active_tokens?: boolean;
  otp_attempts?: number;
  expires_at?: string | null;
  used_at?: string | null;
  instructions: string;
  holder_confirmed: boolean;
  owner_confirmed: boolean;
  completed_at?: string | null;
}

export interface MatchRecord {
  id: string;
  lost_item_id?: string | null;
  found_item_id: string;
  claimant_id?: string | null;
  final_score?: number | null;
  confidence?: number | null;
  tier: string;
  state: string;
  signal_vector: Record<string, SignalEntry>;
  explanation: string;
  risk_score: number;
  risk_flags: string[];
  decision_rationale: string;
  config_version: string;
  created_at: string;
  updated_at: string;
  lost_item?: Item | null;
  found_item?: Item | null;
  verification?: {
    id: string;
    result: string;
    trust_score?: number | null;
    attempts_left: number;
    locked_until?: string | null;
  };
  handover?: Handover;
  viewer_role_in_match?: "admin" | "finder" | "claimant";
}

export interface TraceEvent {
  event: string;
  agent: string;
  status: string;
  started_at: string;
  duration_ms?: number | null;
  summary: string;
  payload?: Record<string, unknown>;
}

export interface ReportDetail {
  item: Item;
  matches: MatchRecord[];
  trace: TraceEvent[];
  completed: boolean;
  mock_mode: boolean;
}

export interface VerificationQuestion {
  id: string;
  type: "content" | "appearance" | "identifier" | "decoy";
  question: string;
}

export interface VerificationStart {
  verification_id: string;
  match_id: string;
  attempts_left: number;
  locked_until?: string | null;
  result: string;
  questions: VerificationQuestion[];
}

export interface VerificationAnswerResult {
  trust_score: number;
  result: string;
  attempts_left: number;
  locked_until?: string | null;
  next: "handover" | "human_review" | "clarify" | "retry" | "locked";
  grades: Array<{ id: string; score: number; note: string; is_decoy: boolean }>;
  clarifying_question?: VerificationQuestion | null;
  match_state: string;
  handover?: Handover | null;
}

export interface CampusNode {
  id: string;
  name: string;
  building: string;
  lat: number;
  lng: number;
  x: number;
  y: number;
  edges: Array<{ to: string; meters: number }>;
}

export interface CampusData {
  campus_name: string;
  nodes: CampusNode[];
}

export interface StatsData {
  reported: number;
  matched: number;
  recovered: number;
  avg_minutes_to_match: number;
  mock_mode: boolean;
}

export interface NotificationItem {
  id: string;
  user_id: string;
  type: string;
  title: string;
  body: string;
  link?: string | null;
  read: boolean;
  created_at: string;
}

export interface AuditLogItem {
  id: string;
  entity: string;
  entity_id: string;
  actor: string;
  action: string;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
  reason?: string | null;
  ts: string;
}
