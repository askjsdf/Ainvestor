/**
 * EventHub —— 后端事件中枢（架构设计 §6）。
 * emit 一发三用：①广播给 WS 订阅者 ②落 event_log（非流式 token）③物化到业务表。
 * 保证 REST 快照与 WS 增量一致；支持断线 replay。
 */
import { eq, and, gt, asc, desc, max } from 'drizzle-orm';
import type { AgentEvent, EventHandler, Unsubscribe } from '@ainvestor/shared';
import { db, schema } from '../db';
import { uid } from '../lib';
import { chargeForReport } from '../billing';

type Stamped = AgentEvent & { seq: number };

class EventHub {
  private subs = new Map<string, Set<EventHandler>>();
  private seqs = new Map<string, number>();

  subscribe(projectId: string, fn: EventHandler): Unsubscribe {
    let set = this.subs.get(projectId);
    if (!set) this.subs.set(projectId, (set = new Set()));
    set.add(fn);
    return () => set!.delete(fn);
  }

  private async nextSeq(projectId: string): Promise<number> {
    let cur = this.seqs.get(projectId);
    if (cur === undefined) {
      const [row] = await db
        .select({ m: max(schema.eventLog.seq) })
        .from(schema.eventLog)
        .where(eq(schema.eventLog.projectId, projectId));
      cur = row?.m ?? 0;
    }
    cur += 1;
    this.seqs.set(projectId, cur);
    return cur;
  }

  async emit(event: AgentEvent): Promise<void> {
    const seq = await this.nextSeq(event.projectId);
    const stamped: Stamped = { ...event, seq };

    // 物化到业务表
    await this.materialize(event);

    // 落 event_log（流式 token 不落，太碎；断线靠快照+非token事件）
    if (event.type !== 'agent.token') {
      await db.insert(schema.eventLog).values({
        id: uid(),
        projectId: event.projectId,
        seq,
        type: event.type,
        payload: event as unknown as Record<string, unknown>,
      });
    }

    // 广播
    const set = this.subs.get(event.projectId);
    if (set) for (const fn of set) fn(stamped);
  }

  /** 断线重连：补发 sinceSeq 之后的非 token 事件 */
  async replay(projectId: string, sinceSeq: number): Promise<AgentEvent[]> {
    const rows = await db
      .select()
      .from(schema.eventLog)
      .where(and(eq(schema.eventLog.projectId, projectId), gt(schema.eventLog.seq, sinceSeq)))
      .orderBy(asc(schema.eventLog.seq));
    return rows.map((r) => ({ ...(r.payload as object), seq: r.seq }) as unknown as AgentEvent);
  }

  // ---- 事件 → 业务表物化 ----
  private async materialize(e: AgentEvent): Promise<void> {
    switch (e.type) {
      case 'run.started': {
        await db
          .insert(schema.runs)
          .values({ id: e.runId, projectId: e.projectId, status: 'running' })
          .onConflictDoUpdate({ target: schema.runs.id, set: { status: 'running', updatedAt: new Date() } });
        for (const n of e.nodes) {
          await db
            .insert(schema.runNodes)
            .values({
              id: n.id,
              runId: e.runId,
              workflowId: n.workflowId,
              title: n.title,
              status: n.status,
              agentIds: n.agentIds,
              progress: n.progress,
            })
            .onConflictDoUpdate({
              target: schema.runNodes.id,
              set: { status: n.status, agentIds: n.agentIds, progress: n.progress },
            });
        }
        await db.update(schema.projects).set({ activeRunId: e.runId }).where(eq(schema.projects.id, e.projectId));
        break;
      }
      case 'node.started':
        await db
          .update(schema.runNodes)
          .set({ status: 'running', startedAt: new Date() })
          .where(eq(schema.runNodes.id, e.nodeId));
        break;
      case 'node.completed':
        await db
          .update(schema.runNodes)
          .set({ status: 'completed', progress: 100, completedAt: new Date() })
          .where(eq(schema.runNodes.id, e.nodeId));
        break;
      case 'run.completed':
        await db.update(schema.runs).set({ status: 'completed', updatedAt: new Date() }).where(eq(schema.runs.id, e.runId));
        break;
      case 'run.failed':
        // 终态落库（有 runId 才是 WorkflowRunner run；stopped=主动停止记 idle，其余记 error）
        if (e.runId) {
          await db.update(schema.runs)
            .set({ status: e.reason === 'stopped' ? 'idle' : 'error', updatedAt: new Date() })
            .where(eq(schema.runs.id, e.runId));
        }
        break;
      case 'agent.output': {
        const r = e.report;
        // 计费：报告落库变 ready 即扣 5（按 reportId 幂等，一份只扣一次；失败不会到这里）
        if (r.status === 'ready') {
          void chargeForReport(r.projectId, r.id, r.title);
          // 阶段报告落定 → 触发「项目笔记」增量更新（debounce 合并一批；动态 import 避免循环依赖）
          void import('../runtime/notes').then((m) => m.scheduleNotesUpdate(r.projectId)).catch(() => {});
        } else if (r.status === 'error') {
          void import('../analytics').then((m) => m.track('report.failed', { projectId: r.projectId, props: { agentId: r.agentId, title: r.title } })).catch(() => {});
        }
        const kind = r.kind ?? 'report';
        const [existing] = await db
          .select({ id: schema.reports.id })
          .from(schema.reports)
          .where(eq(schema.reports.id, r.id))
          .limit(1);

        if (existing) {
          // 同一文档的后续事件（如 streaming→ready）：只更新内容，不动版本归属
          await db
            .update(schema.reports)
            .set({
              markdown: r.markdown,
              content: r.content ?? null,
              scores: r.scores ?? null,
              radar: r.radar ?? null,
              totalScore: r.totalScore ?? null,
              conclusion: r.conclusion ?? null,
              references: r.references ?? null,
              internalRefs: r.internalRefs ?? null,
              trace: r.trace ?? null,
              status: r.status,
              updatedAt: new Date(),
            })
            .where(eq(schema.reports.id, r.id));
          break;
        }

        // 新文档：解析版本归属
        let lineageId = r.lineageId ?? null;
        let version = 1;
        if (lineageId) {
          // 显式指定 lineage（P4：AI 判定为某文档的新版本）→ 接续该 lineage
          const [prev] = await db
            .select({ version: schema.reports.version })
            .from(schema.reports)
            .where(eq(schema.reports.lineageId, lineageId))
            .orderBy(desc(schema.reports.version))
            .limit(1);
          version = prev ? (prev.version ?? 1) + 1 : 1;
          await db.update(schema.reports).set({ isLatest: false }).where(eq(schema.reports.lineageId, lineageId));
        } else {
          // 默认自动归组：按 (project, agent, kind, title) 续版本
          // 含 title 才能区分同一专家的不同主题报告（同标题=新版本，不同标题=新文档）
          const [prev] = await db
            .select({ id: schema.reports.id, lineageId: schema.reports.lineageId, version: schema.reports.version })
            .from(schema.reports)
            .where(
              and(
                eq(schema.reports.projectId, r.projectId),
                eq(schema.reports.agentId, r.agentId),
                eq(schema.reports.kind, kind),
                eq(schema.reports.title, r.title),
                eq(schema.reports.isLatest, true),
              ),
            )
            .limit(1);
          if (prev) {
            lineageId = prev.lineageId ?? prev.id;
            version = (prev.version ?? 1) + 1;
            await db.update(schema.reports).set({ isLatest: false }).where(eq(schema.reports.lineageId, lineageId));
          } else {
            lineageId = r.id;
            version = 1;
          }
        }

        // 把解析后的版本信息写回事件对象，使广播给前端的事件携带正确 lineage/version
        // （runAgentReport 的 final 会展开同一 skeleton 对象，ready 事件也随之带上）
        r.lineageId = lineageId ?? undefined;
        r.version = version;
        r.isLatest = true;

        await db.insert(schema.reports).values({
          id: r.id,
          projectId: r.projectId,
          runId: r.runId,
          agentId: r.agentId,
          kind,
          title: r.title,
          markdown: r.markdown,
          content: r.content ?? null,
          scores: r.scores ?? null,
          radar: r.radar ?? null,
          totalScore: r.totalScore ?? null,
          conclusion: r.conclusion ?? null,
          conversationId: r.conversationId ?? null,
          references: r.references ?? null,
          internalRefs: r.internalRefs ?? null,
          trace: r.trace ?? null,
          lineageId,
          version,
          isLatest: true,
          status: r.status,
        });
        break;
      }
      case 'chat.message':
      case 'meeting.message': {
        const m = e.message;
        await db
          .insert(schema.chatMessages)
          .values({
            id: m.id,
            projectId: m.projectId,
            conversationId: m.conversationId,
            runId: null,
            authorType: m.authorType,
            agentId: m.agentId ?? null,
            mentions: m.mentions ?? null,
            content: m.content,
          })
          .onConflictDoUpdate({ target: schema.chatMessages.id, set: { content: m.content } });
        break;
      }
      case 'blocker.raised':
        await db.insert(schema.blockers).values({
          id: e.blocker.id,
          projectId: e.blocker.projectId,
          agentId: e.blocker.agentId,
          kind: e.blocker.kind,
          description: e.blocker.description,
          priority: e.blocker.priority,
          status: e.blocker.status,
          recommendedAction: e.blocker.recommendedAction ?? null,
        });
        break;
      case 'blocker.resolved':
        await db
          .update(schema.blockers)
          .set({ status: 'resolved', resolvedAt: new Date() })
          .where(eq(schema.blockers.id, e.blockerId));
        break;
      case 'deliverable.updated': {
        const d = e.deliverable;
        await db
          .insert(schema.deliverables)
          .values({
            id: d.id,
            projectId: d.projectId,
            name: d.name,
            kind: d.kind,
            status: d.status,
            progress: d.progress,
            reportId: d.reportId ?? null,
            conversationId: d.conversationId ?? null,
          })
          .onConflictDoUpdate({
            target: schema.deliverables.id,
            set: { status: d.status, progress: d.progress, updatedAt: new Date() },
          });
        break;
      }
      // agent.status / agent.token：瞬态，仅广播不落库
    }
  }
}

export const eventHub = new EventHub();
