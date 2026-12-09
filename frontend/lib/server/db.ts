import { attachDatabasePool } from "@vercel/functions";
import { Pool, PoolClient, QueryResult, QueryResultRow } from "pg";
import { getServerConfig } from "./config";

declare global {
  var __reunitePgPool: Pool | undefined;
  var __reuniteSchemaPromise: Promise<void> | undefined;
}

function getPool(): Pool {
  if (globalThis.__reunitePgPool) {
    return globalThis.__reunitePgPool;
  }
  const cfg = getServerConfig();
  const connectionString = cfg.DATABASE_URL || cfg.DATABASE_URL_UNPOOLED;
  if (!connectionString) {
    throw new Error(
      "DATABASE_URL is not configured. Connect Neon Postgres in .env or Vercel Environment Variables."
    );
  }
  const pool = new Pool({
    connectionString,
    max: 5,
    idleTimeoutMillis: 20_000,
    connectionTimeoutMillis: 25_000,
    keepAlive: true,
    ssl: connectionString.includes("localhost") || connectionString.includes("127.0.0.1")
      ? undefined
      : { rejectUnauthorized: false },
  });
  pool.on("error", () => {
    // Allow pg-pool to discard terminated idle connections silently
  });
  attachDatabasePool(pool);
  globalThis.__reunitePgPool = pool;
  return pool;
}

export async function ensureSchema(): Promise<void> {
  if (globalThis.__reuniteSchemaPromise) {
    return globalThis.__reuniteSchemaPromise;
  }
  const pool = getPool();
  const promise = (async () => {
    const ddlStatements = [
      `CREATE TABLE IF NOT EXISTS users (
        id VARCHAR(36) PRIMARY KEY,
        name VARCHAR(120) NOT NULL,
        email VARCHAR(255) NOT NULL UNIQUE,
        password_hash VARCHAR(255) NOT NULL,
        role VARCHAR(20) NOT NULL DEFAULT 'user',
        reg_no VARCHAR(64),
        department VARCHAR(120),
        phone VARCHAR(32),
        avatar_url VARCHAR(500),
        bio TEXT,
        notif_inapp BOOLEAN NOT NULL DEFAULT true,
        notif_email BOOLEAN NOT NULL DEFAULT true,
        trust_score DOUBLE PRECISION NOT NULL DEFAULT 0.5,
        is_deleted BOOLEAN NOT NULL DEFAULT false,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE TABLE IF NOT EXISTS items (
        id VARCHAR(36) PRIMARY KEY,
        type VARCHAR(10) NOT NULL,
        user_id VARCHAR(36) REFERENCES users(id),
        status VARCHAR(20) NOT NULL DEFAULT 'processing',
        title VARCHAR(200) NOT NULL,
        category VARCHAR(64) NOT NULL,
        color VARCHAR(64),
        brand VARCHAR(100),
        description TEXT NOT NULL,
        location_node VARCHAR(64) NOT NULL,
        location_text VARCHAR(255),
        time_from TIMESTAMPTZ,
        time_to TIMESTAMPTZ,
        found_at TIMESTAMPTZ,
        value_tier VARCHAR(16) NOT NULL DEFAULT 'medium',
        public_profile JSONB NOT NULL DEFAULT '{}'::jsonb,
        hidden_profile JSONB NOT NULL DEFAULT '{}'::jsonb,
        identifiers JSONB NOT NULL DEFAULT '[]'::jsonb,
        photos JSONB NOT NULL DEFAULT '[]'::jsonb,
        photo_public BOOLEAN NOT NULL DEFAULT true,
        sensitive_photo BOOLEAN NOT NULL DEFAULT false,
        item_holder VARCHAR(32),
        embedding_text JSONB,
        embedding_image JSONB,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE INDEX IF NOT EXISTS ix_items_type_status ON items(type, status)`,
      `CREATE INDEX IF NOT EXISTS ix_items_user_id ON items(user_id)`,
      `CREATE TABLE IF NOT EXISTS matches (
        id VARCHAR(36) PRIMARY KEY,
        lost_item_id VARCHAR(36) REFERENCES items(id),
        found_item_id VARCHAR(36) NOT NULL REFERENCES items(id),
        claimant_id VARCHAR(36) REFERENCES users(id),
        final_score DOUBLE PRECISION,
        confidence DOUBLE PRECISION,
        tier VARCHAR(10) NOT NULL DEFAULT 'B',
        state VARCHAR(20) NOT NULL DEFAULT 'candidate',
        signal_vector JSONB NOT NULL DEFAULT '{}'::jsonb,
        explanation TEXT NOT NULL DEFAULT '',
        risk_score DOUBLE PRECISION NOT NULL DEFAULT 0.0,
        risk_flags JSONB NOT NULL DEFAULT '[]'::jsonb,
        decision_rationale TEXT NOT NULL DEFAULT '',
        config_version VARCHAR(32) NOT NULL DEFAULT 'v1.0',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        CONSTRAINT uq_lost_found_pair UNIQUE (lost_item_id, found_item_id)
      )`,
      `CREATE TABLE IF NOT EXISTS verifications (
        id VARCHAR(36) PRIMARY KEY,
        match_id VARCHAR(36) NOT NULL UNIQUE REFERENCES matches(id),
        claimant_id VARCHAR(36) NOT NULL REFERENCES users(id),
        questions_json JSONB NOT NULL DEFAULT '[]'::jsonb,
        answers_json JSONB NOT NULL DEFAULT '[]'::jsonb,
        grades_json JSONB NOT NULL DEFAULT '[]'::jsonb,
        trust_score DOUBLE PRECISION,
        attempts INTEGER NOT NULL DEFAULT 3,
        clarifying_used BOOLEAN NOT NULL DEFAULT false,
        locked_until TIMESTAMPTZ,
        result VARCHAR(20) NOT NULL DEFAULT 'pending',
        started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE TABLE IF NOT EXISTS handovers (
        id VARCHAR(36) PRIMARY KEY,
        match_id VARCHAR(36) NOT NULL UNIQUE REFERENCES matches(id),
        location VARCHAR(200) NOT NULL DEFAULT 'Security Desk (Main Gate)',
        slot_options JSONB NOT NULL DEFAULT '[]'::jsonb,
        chosen_slot VARCHAR(120),
        qr_token VARCHAR(120) NOT NULL,
        otp_hash VARCHAR(255) NOT NULL,
        otp_code VARCHAR(12) NOT NULL,
        instructions TEXT NOT NULL DEFAULT '',
        holder_confirmed BOOLEAN NOT NULL DEFAULT false,
        owner_confirmed BOOLEAN NOT NULL DEFAULT false,
        completed_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE TABLE IF NOT EXISTS notifications (
        id VARCHAR(36) PRIMARY KEY,
        user_id VARCHAR(36) NOT NULL REFERENCES users(id),
        type VARCHAR(50) NOT NULL,
        title VARCHAR(200) NOT NULL,
        body TEXT NOT NULL,
        link VARCHAR(300),
        read BOOLEAN NOT NULL DEFAULT false,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE TABLE IF NOT EXISTS audit_logs (
        id VARCHAR(36) PRIMARY KEY,
        entity VARCHAR(64) NOT NULL,
        entity_id VARCHAR(64) NOT NULL,
        actor VARCHAR(120) NOT NULL,
        action VARCHAR(120) NOT NULL,
        before JSONB,
        after JSONB,
        reason TEXT,
        ts TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
    ];
    for (const stmt of ddlStatements) {
      await pool.query(stmt);
    }
  })().catch((err) => {
    globalThis.__reuniteSchemaPromise = undefined;
    throw err;
  });
  globalThis.__reuniteSchemaPromise = promise;
  return promise;
}

function isTransientDbError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  return (
    msg.includes("connection terminated") ||
    msg.includes("connection timeout") ||
    msg.includes("econnreset") ||
    msg.includes("etimedout")
  );
}

export async function dbQuery<T extends QueryResultRow = QueryResultRow>(
  sql: string,
  params: unknown[] = []
): Promise<QueryResult<T>> {
  await ensureSchema();
  try {
    return await getPool().query<T>(sql, params);
  } catch (err) {
    if (isTransientDbError(err)) {
      return getPool().query<T>(sql, params);
    }
    throw err;
  }
}

export async function dbQueryOne<T extends QueryResultRow = QueryResultRow>(
  sql: string,
  params: unknown[] = []
): Promise<T | null> {
  const res = await dbQuery<T>(sql, params);
  return res.rows[0] ?? null;
}

export async function withTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  await ensureSchema();
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    const out = await fn(client);
    await client.query("COMMIT");
    return out;
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

export async function checkDbHealth(): Promise<{ connected: boolean; dialect: string; branch: string | null }> {
  const cfg = getServerConfig();
  try {
    await getPool().query("SELECT 1");
    return {
      connected: true,
      dialect: "postgresql",
      branch: cfg.NEON_BRANCH || null,
    };
  } catch {
    return {
      connected: false,
      dialect: "postgresql",
      branch: cfg.NEON_BRANCH || null,
    };
  }
}
