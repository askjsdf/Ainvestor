import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import * as schema from './schema';

/**
 * 开发/自测用 PGlite（进程内嵌 Postgres，wasm，零安装）。
 * 生产切真 Postgres：换成 drizzle-orm/node-postgres + 连接串即可，schema 不变。
 * 传入 dataDir（文件路径）则持久化，否则内存（每次启动重置）。
 */
export function createDb(dataDir?: string) {
  const pg = new PGlite(dataDir);
  const db = drizzle(pg, { schema });
  return { pg, db };
}

export type Db = ReturnType<typeof createDb>['db'];

/** 建表（CREATE TABLE IF NOT EXISTS，与 schema.ts 对齐） */
export async function initSchema(pg: PGlite): Promise<void> {
  await pg.exec(`
    CREATE TABLE IF NOT EXISTS organizations (
      id text PRIMARY KEY, name text NOT NULL, type text NOT NULL DEFAULT 'VC',
      credits integer NOT NULL DEFAULT 500, investment_prefs text,
      sectors jsonb NOT NULL DEFAULT '[]',
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS credit_ledger (
      id text PRIMARY KEY, org_id text NOT NULL, delta integer NOT NULL, reason text NOT NULL,
      report_id text, project_id text, balance_after integer NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS credit_ledger_org_idx ON credit_ledger(org_id);
    CREATE TABLE IF NOT EXISTS users (
      id text PRIMARY KEY, name text NOT NULL, email text NOT NULL UNIQUE,
      password_hash text NOT NULL, role text NOT NULL DEFAULT 'im',
      avatar text NOT NULL DEFAULT '', last_active_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS analytics_events (
      id text PRIMARY KEY, ts timestamptz NOT NULL DEFAULT now(),
      org_id text, user_id text, event text NOT NULL,
      source text NOT NULL DEFAULT 'server', project_id text, props jsonb
    );
    CREATE INDEX IF NOT EXISTS analytics_ts_idx ON analytics_events(ts);
    CREATE INDEX IF NOT EXISTS analytics_event_idx ON analytics_events(event);
    CREATE TABLE IF NOT EXISTS staff (
      id text PRIMARY KEY, org_id text NOT NULL, user_id text NOT NULL,
      status text NOT NULL DEFAULT 'active', joined_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS staff_org_user_idx ON staff(org_id, user_id);
    CREATE TABLE IF NOT EXISTS projects (
      id text PRIMARY KEY, org_id text NOT NULL, name text NOT NULL,
      industry text NOT NULL DEFAULT '', financing_round text NOT NULL DEFAULT '',
      stage text NOT NULL DEFAULT 'bp', risk_level text NOT NULL DEFAULT 'medium',
      ai_confidence integer NOT NULL DEFAULT 0, description text NOT NULL DEFAULT '',
      fact_card text, overview jsonb, current_stage text,
      note jsonb, note_pending jsonb, note_unseen boolean NOT NULL DEFAULT false, note_updated_at timestamptz,
      owner_user_id text, owner_name text NOT NULL DEFAULT '',
      radar jsonb NOT NULL DEFAULT '[]', source_count integer NOT NULL DEFAULT 0,
      analyzed_percent integer NOT NULL DEFAULT 0, active_run_id text,
      created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS projects_org_idx ON projects(org_id);
    CREATE TABLE IF NOT EXISTS sources (
      id text PRIMARY KEY, project_id text NOT NULL, name text NOT NULL, kind text NOT NULL,
      size text NOT NULL DEFAULT '', storage_key text, parse_status text NOT NULL DEFAULT 'pending',
      parsed_text text, generated_by_agent_id text, created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS sources_project_idx ON sources(project_id);
    CREATE TABLE IF NOT EXISTS runs (
      id text PRIMARY KEY, project_id text NOT NULL, status text NOT NULL DEFAULT 'running',
      created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS run_nodes (
      id text PRIMARY KEY, run_id text NOT NULL, workflow_id text NOT NULL, title text NOT NULL,
      status text NOT NULL DEFAULT 'pending', agent_ids jsonb NOT NULL DEFAULT '[]',
      progress integer NOT NULL DEFAULT 0, started_at timestamptz, completed_at timestamptz
    );
    CREATE INDEX IF NOT EXISTS run_nodes_run_idx ON run_nodes(run_id);
    CREATE TABLE IF NOT EXISTS reports (
      id text PRIMARY KEY, project_id text NOT NULL, run_id text NOT NULL, agent_id text NOT NULL,
      kind text NOT NULL DEFAULT 'report',
      title text NOT NULL, markdown text NOT NULL DEFAULT '', content jsonb, scores jsonb, radar jsonb,
      total_score real, conclusion text, conversation_id text, "references" jsonb, internal_refs jsonb, trace jsonb,
      lineage_id text, version integer NOT NULL DEFAULT 1, is_latest boolean NOT NULL DEFAULT true,
      status text NOT NULL DEFAULT 'draft',
      created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS reports_project_idx ON reports(project_id);
    CREATE TABLE IF NOT EXISTS deliverables (
      id text PRIMARY KEY, project_id text NOT NULL, name text NOT NULL, kind text NOT NULL,
      status text NOT NULL DEFAULT 'generating', progress integer NOT NULL DEFAULT 0,
      storage_key text, report_id text, conversation_id text, updated_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS blockers (
      id text PRIMARY KEY, project_id text NOT NULL, agent_id text NOT NULL, kind text NOT NULL,
      description text NOT NULL, priority text NOT NULL DEFAULT 'medium', status text NOT NULL DEFAULT 'pending',
      recommended_action text, created_at timestamptz NOT NULL DEFAULT now(), resolved_at timestamptz
    );
    CREATE TABLE IF NOT EXISTS conversations (
      id text PRIMARY KEY, project_id text NOT NULL, kind text NOT NULL,
      agent_id text, title text, members jsonb, created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS conversations_project_idx ON conversations(project_id);
    CREATE TABLE IF NOT EXISTS chat_messages (
      id text PRIMARY KEY, project_id text NOT NULL, conversation_id text NOT NULL DEFAULT '',
      run_id text, author_type text NOT NULL, agent_id text, mentions jsonb,
      content text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS chat_project_idx ON chat_messages(project_id);
    CREATE TABLE IF NOT EXISTS event_log (
      id text PRIMARY KEY, project_id text NOT NULL, seq bigint NOT NULL, type text NOT NULL,
      payload jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS event_log_proj_seq_idx ON event_log(project_id, seq);
    CREATE TABLE IF NOT EXISTS agent_configs (
      id text PRIMARY KEY, org_id text NOT NULL, agent_id text, provider text NOT NULL,
      model text NOT NULL, settings jsonb NOT NULL DEFAULT '{}'
    );
    CREATE TABLE IF NOT EXISTS usage_records (
      id text PRIMARY KEY, org_id text NOT NULL, project_id text, tokens integer NOT NULL DEFAULT 0,
      cost numeric NOT NULL DEFAULT 0, created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS invite_codes (
      code text PRIMARY KEY, note text NOT NULL DEFAULT '',
      created_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz,
      used_at timestamptz, used_by_user_id text
    );
  `);

  // ── 迁移：为已存在的旧库补列（首次升级到"双对话域"架构）──
  await pg.exec(`
    ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS conversation_id text NOT NULL DEFAULT '';
    ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS mentions jsonb;
    ALTER TABLE conversations ADD COLUMN IF NOT EXISTS title text;
    ALTER TABLE conversations ADD COLUMN IF NOT EXISTS members jsonb;
    ALTER TABLE reports ADD COLUMN IF NOT EXISTS conversation_id text;
    ALTER TABLE deliverables ADD COLUMN IF NOT EXISTS conversation_id text;
    ALTER TABLE reports ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'report';
    ALTER TABLE reports ADD COLUMN IF NOT EXISTS content jsonb;
    ALTER TABLE reports ADD COLUMN IF NOT EXISTS lineage_id text;
    ALTER TABLE reports ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 1;
    ALTER TABLE reports ADD COLUMN IF NOT EXISTS is_latest boolean NOT NULL DEFAULT true;
    ALTER TABLE reports ADD COLUMN IF NOT EXISTS "references" jsonb;
    ALTER TABLE reports ADD COLUMN IF NOT EXISTS internal_refs jsonb;
    ALTER TABLE reports ADD COLUMN IF NOT EXISTS trace jsonb;
    ALTER TABLE projects ADD COLUMN IF NOT EXISTS fact_card text;
    ALTER TABLE projects ADD COLUMN IF NOT EXISTS overview jsonb;
    ALTER TABLE projects ADD COLUMN IF NOT EXISTS current_stage text;
    ALTER TABLE projects ADD COLUMN IF NOT EXISTS note jsonb;
    ALTER TABLE projects ADD COLUMN IF NOT EXISTS note_pending jsonb;
    ALTER TABLE projects ADD COLUMN IF NOT EXISTS note_unseen boolean NOT NULL DEFAULT false;
    ALTER TABLE projects ADD COLUMN IF NOT EXISTS note_updated_at timestamptz;
    ALTER TABLE organizations ADD COLUMN IF NOT EXISTS credits integer NOT NULL DEFAULT 500;
    ALTER TABLE organizations ADD COLUMN IF NOT EXISTS investment_prefs text;
    ALTER TABLE organizations ADD COLUMN IF NOT EXISTS sectors jsonb NOT NULL DEFAULT '[]';
    ALTER TABLE users ADD COLUMN IF NOT EXISTS last_active_at timestamptz;
    CREATE INDEX IF NOT EXISTS chat_conversation_idx ON chat_messages(conversation_id);
    CREATE INDEX IF NOT EXISTS reports_lineage_idx ON reports(lineage_id);
  `);
}
