/**
 * 会话服务 —— 团队群聊 / 专家私聊 的创建与历史读取。
 * 会话 id 约定见 shared：team_<projectId> / priv_<projectId>__<agentId>。
 */
import { and, asc, desc, eq } from 'drizzle-orm';
import {
  AGENTS,
  teamConversationId,
  privateConversationId,
  customConversationId,
  type AgentId,
  type ChatMessage,
  type Conversation,
} from '@ainvestor/shared';
import { db, schema, toChatDTO, toConversationDTO } from '../db';
import { uid } from '../lib';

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

/** 新建自定义群聊会话（用户拉若干专家开的新对话），返回其 DTO */
export async function createCustomConversation(
  projectId: string,
  title: string,
  members: AgentId[],
): Promise<Conversation> {
  const id = customConversationId(projectId, uid());
  const row = { id, projectId, kind: 'custom' as const, title: title || null, members };
  await db.insert(schema.conversations).values(row);
  return toConversationDTO({ ...row, agentId: null, title: title || null, createdAt: new Date() });
}

/** 读取某会话原始行（用于自定义群聊：取成员/标题） */
export async function getConversation(projectId: string, conversationId: string) {
  const [row] = await db
    .select()
    .from(schema.conversations)
    .where(and(eq(schema.conversations.id, conversationId), eq(schema.conversations.projectId, projectId)))
    .limit(1);
  return row;
}

/** 列出某项目的全部自定义群聊（时间倒序，新的在前） */
export async function listCustomConversations(projectId: string): Promise<Conversation[]> {
  const rows = await db
    .select()
    .from(schema.conversations)
    .where(and(eq(schema.conversations.projectId, projectId), eq(schema.conversations.kind, 'custom')))
    .orderBy(desc(schema.conversations.createdAt));
  return rows.map(toConversationDTO);
}

/** 删除某自定义群聊（连同其消息）。仅允许删 custom，避免误删团队/私聊 */
export async function deleteCustomConversation(projectId: string, conversationId: string): Promise<void> {
  const row = await getConversation(projectId, conversationId);
  if (!row || row.kind !== 'custom') return;
  await db.delete(schema.chatMessages).where(eq(schema.chatMessages.conversationId, conversationId));
  await db.delete(schema.conversations).where(eq(schema.conversations.id, conversationId));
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
