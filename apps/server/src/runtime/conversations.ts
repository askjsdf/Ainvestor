/**
 * 会话服务 —— 团队群聊 / 专家私聊 的创建与历史读取。
 * 会话 id 约定见 shared：team_<projectId> / priv_<projectId>__<agentId>。
 */
import { asc, desc, eq } from 'drizzle-orm';
import {
  AGENTS,
  teamConversationId,
  privateConversationId,
  type AgentId,
  type ChatMessage,
} from '@ainvestor/shared';
import { db, schema, toChatDTO } from '../db';

/** 确保团队群聊会话存在，返回其 id */
export async function ensureTeamConversation(projectId: string): Promise<string> {
  const id = teamConversationId(projectId);
  await db
    .insert(schema.conversations)
    .values({ id, projectId, kind: 'team' })
    .onConflictDoNothing();
  return id;
}

/** 确保某专家私聊会话存在，返回其 id */
export async function ensurePrivateConversation(projectId: string, agentId: AgentId): Promise<string> {
  const id = privateConversationId(projectId, agentId);
  await db
    .insert(schema.conversations)
    .values({ id, projectId, kind: 'private', agentId })
    .onConflictDoNothing();
  return id;
}

/** 拉取某会话最近 N 条消息，格式化为「发言人：内容」的对话历史文本，供注入 LLM 上下文 */
export async function loadHistoryText(conversationId: string, limit = 16): Promise<string> {
  const rows = await db
    .select()
    .from(schema.chatMessages)
    .where(eq(schema.chatMessages.conversationId, conversationId))
    .orderBy(desc(schema.chatMessages.createdAt))
    .limit(limit);
  return rows
    .reverse()
    .map((r) => {
      const who =
        r.authorType === 'user'
          ? '用户'
          : r.authorType === 'agent'
            ? AGENTS[r.agentId as AgentId]?.nickname ?? '专家'
            : '系统';
      return `${who}：${r.content}`;
    })
    .filter((l) => l.trim().length > 3)
    .join('\n');
}

/** 拉取某会话全部消息（DTO，时间正序） */
export async function listConversationMessages(conversationId: string): Promise<ChatMessage[]> {
  const rows = await db
    .select()
    .from(schema.chatMessages)
    .where(eq(schema.chatMessages.conversationId, conversationId))
    .orderBy(asc(schema.chatMessages.createdAt));
  return rows.map(toChatDTO);
}
