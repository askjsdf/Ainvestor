/**
 * RealClient —— 对接真后端（REST + WebSocket），实现与 MockClient 相同的 AInvestorClient 契约。
 * 通过 VITE_API_BASE 启用（见 services/index.ts）。组件零改动。
 */
import type {
  User,
  Project,
  Source,
  Report,
  Deliverable,
  Blocker,
  Run,
  ChatMessage,
  Conversation,
  ProjectNotes,
  NoteItem,
  AgentEvent,
  AgentId,
  EventHandler,
  Unsubscribe,
  Intervention,
} from '@ainvestor/shared';
import type {
  AInvestorClient,
  LoginInput,
  RegisterInput,
  CreateProjectInput,
  MessageRefs,
  ResearchPlanInput,
} from '../client';
import { tl } from '@/i18n';

const TOKEN_KEY = 'ainvestor.tokens';
const USER_KEY = 'ainvestor.user';
const REMEMBER_KEY = 'ainvestor.remember';

export class RealClient implements AInvestorClient {
  private base: string;
  private wsBase: string;
  private user: User | null = null;
  private access = '';
  private refresh = '';
  private remember = true; // 记住我：true→localStorage(跨重启保留)；false→sessionStorage(关浏览器即失效)
  private sessionExpiredHandled = false;

  constructor(base: string) {
    this.base = base.replace(/\/$/, '');
    // 同源（base 为空）时，WS 用页面 origin 推出绝对 ws/wss 地址；否则由 base 推出。
    this.wsBase = this.base
      ? this.base.replace(/^http/, 'ws')
      : typeof location !== 'undefined'
        ? location.origin.replace(/^http/, 'ws')
        : '';
    try {
      this.remember = localStorage.getItem(REMEMBER_KEY) !== '0';
      // 读取时两处都看：sessionStorage(未记住的本次会话) 优先，其次 localStorage(记住我)
      const t = JSON.parse(sessionStorage.getItem(TOKEN_KEY) ?? localStorage.getItem(TOKEN_KEY) ?? 'null');
      if (t) {
        this.access = t.accessToken;
        this.refresh = t.refreshToken;
      }
      this.user = JSON.parse(sessionStorage.getItem(USER_KEY) ?? localStorage.getItem(USER_KEY) ?? 'null');
    } catch {
      /* ignore */
    }
  }

  /** 按「记住我」把会话写入对应存储（记住→localStorage，否则→sessionStorage），并清另一处，避免残留。 */
  private persistSession() {
    const primary = this.remember ? localStorage : sessionStorage;
    const other = this.remember ? sessionStorage : localStorage;
    primary.setItem(TOKEN_KEY, JSON.stringify({ accessToken: this.access, refreshToken: this.refresh }));
    if (this.user) primary.setItem(USER_KEY, JSON.stringify(this.user));
    localStorage.setItem(REMEMBER_KEY, this.remember ? '1' : '0');
    other.removeItem(TOKEN_KEY);
    other.removeItem(USER_KEY);
  }

  /** 会话彻底失效（access+refresh 都过期）：清登录态 + 跳登录页并提示，登录后跳回原页。 */
  private handleSessionExpired() {
    if (this.sessionExpiredHandled) return; // 并发 401 只处理一次
    this.sessionExpiredHandled = true;
    void this.logout();
    if (typeof window !== 'undefined' && !window.location.pathname.startsWith('/login')) {
      const from = encodeURIComponent(window.location.pathname + window.location.search);
      window.location.href = `/login?expired=1&from=${from}`;
    }
  }

  private async req<T>(path: string, init?: RequestInit, retry = true): Promise<T> {
    const res = await fetch(`${this.base}${path}`, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(this.access ? { Authorization: `Bearer ${this.access}` } : {}),
        ...(init?.headers ?? {}),
      },
    });
    if (res.status === 401 && retry && this.refresh) {
      const ok = await this.tryRefresh();
      if (ok) return this.req<T>(path, init, false);
    }
    // 会话彻底失效（access 过期且 refresh 也失败/过期）→ 干净地跳登录页，而不是被上层误报成「API 未启动」
    if (res.status === 401) {
      this.handleSessionExpired();
      throw new Error('401 SESSION_EXPIRED');
    }
    // 积分不足：全局提示（各处动作多为 fire-and-forget，这里是唯一choke point）
    if (res.status === 402) {
      let msg = tl('settings.lowBalance');
      try { msg = (await res.json())?.error || msg; } catch { /* ignore */ }
      if (typeof window !== 'undefined') window.alert(msg);
      throw new Error('402 NO_CREDITS');
    }
    if (!res.ok) throw new Error(`${res.status} ${path}`);
    const text = await res.text();
    return (text ? JSON.parse(text) : null) as T;
  }

  private async tryRefresh(): Promise<boolean> {
    try {
      const res = await fetch(`${this.base}/api/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken: this.refresh }),
      });
      if (!res.ok) return false;
      const t = await res.json();
      this.access = t.accessToken;
      this.refresh = t.refreshToken;
      this.persistSession(); // 续期后写回当前存储（滑动会话：refresh 也轮换、窗口顺延）
      return true;
    } catch {
      return false;
    }
  }

  async login(input: LoginInput): Promise<User> {
    const r = await this.req<{ user: User; accessToken: string; refreshToken: string }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: input.email, password: input.password }),
    });
    this.remember = input.remember !== false; // 默认记住我
    this.access = r.accessToken;
    this.refresh = r.refreshToken;
    this.user = r.user;
    this.sessionExpiredHandled = false;
    this.persistSession();
    return r.user;
  }

  async register(input: RegisterInput): Promise<User> {
    const r = await this.req<{ user: User; accessToken: string; refreshToken: string }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(input),
    });
    this.remember = true; // 注册即登录，默认记住
    this.access = r.accessToken;
    this.refresh = r.refreshToken;
    this.user = r.user;
    this.sessionExpiredHandled = false;
    this.persistSession();
    return r.user;
  }

  async logout(): Promise<void> {
    this.user = null;
    this.access = '';
    this.refresh = '';
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
    localStorage.removeItem(REMEMBER_KEY);
    sessionStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem(USER_KEY);
  }

  getCurrentUser(): User | null {
    return this.user;
  }

  listProjects() {
    return this.req<Project[]>('/api/projects');
  }
  getProject(id: string) {
    return this.req<Project | null>(`/api/projects/${id}`);
  }
  createProject(input: CreateProjectInput) {
    return this.req<Project>('/api/projects', { method: 'POST', body: JSON.stringify(input) });
  }
  renameProject(id: string, name: string) {
    return this.req<Project>(`/api/projects/${id}`, { method: 'PATCH', body: JSON.stringify({ name }) });
  }
  deleteProject(id: string) {
    return this.req<void>(`/api/projects/${id}`, { method: 'DELETE' });
  }

  listSources(projectId: string) {
    return this.req<Source[]>(`/api/projects/${projectId}/sources`);
  }
  async uploadSource(projectId: string, file: File): Promise<Source> {
    const fd = new FormData();
    fd.append('file', file);
    const res = await fetch(`${this.base}/api/projects/${projectId}/sources`, {
      method: 'POST',
      headers: this.access ? { Authorization: `Bearer ${this.access}` } : {},
      body: fd, // 不手动设 Content-Type，浏览器自动带 boundary
    });
    if (!res.ok) throw new Error(`${res.status} upload`);
    return res.json();
  }

  async deleteSource(projectId: string, sourceId: string) {
    await this.req<void>(`/api/projects/${projectId}/sources/${sourceId}`, { method: 'DELETE' });
  }

  async getSourceFileUrl(projectId: string, sourceId: string) {
    const res = await fetch(`${this.base}/api/projects/${projectId}/sources/${sourceId}/raw`, {
      headers: { Authorization: `Bearer ${this.access}` },
    });
    if (!res.ok) return null;
    const blob = await res.blob();
    const contentType = res.headers.get('Content-Type') || blob.type || 'application/octet-stream';
    return { url: URL.createObjectURL(blob), contentType };
  }

  async downloadSource(projectId: string, sourceId: string, filename: string) {
    const res = await fetch(`${this.base}/api/projects/${projectId}/sources/${sourceId}/raw`, {
      headers: { Authorization: `Bearer ${this.access}` },
    });
    if (!res.ok) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  getRun(projectId: string) {
    return this.req<Run | null>(`/api/projects/${projectId}/run`);
  }
  listReports(projectId: string) {
    return this.req<Report[]>(`/api/projects/${projectId}/reports`);
  }
  listDocumentVersions(projectId: string, lineageId: string) {
    return this.req<Report[]>(`/api/projects/${projectId}/documents/${lineageId}/versions`);
  }
  listDeliverables(projectId: string) {
    return this.req<Deliverable[]>(`/api/projects/${projectId}/deliverables`);
  }
  async downloadDeliverable(projectId: string, deliverableId: string, filename: string) {
    const res = await fetch(`${this.base}/api/projects/${projectId}/deliverables/${deliverableId}/download`, {
      headers: { Authorization: `Bearer ${this.access}` },
    });
    if (!res.ok) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }
  private async downloadUrl(path: string) {
    const res = await fetch(`${this.base}${path}`, { headers: { Authorization: `Bearer ${this.access}` } });
    if (!res.ok) return;
    const dispo = res.headers.get('Content-Disposition') || '';
    const m = dispo.match(/filename\*=UTF-8''([^;]+)/);
    const filename = m ? decodeURIComponent(m[1]) : 'download';
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }
  async exportDocument(projectId: string, docId: string, format: 'word' | 'pdf' | 'ppt') {
    await this.downloadUrl(`/api/projects/${projectId}/documents/${docId}/export?format=${format}`);
  }
  async exportBundle(projectId: string, format: 'word' | 'pdf' | 'ppt') {
    await this.downloadUrl(`/api/projects/${projectId}/export?format=${format}`);
  }
  async exportOverview(projectId: string, format: 'word' | 'pdf' | 'ppt') {
    await this.downloadUrl(`/api/projects/${projectId}/overview/export?format=${format}`);
  }

  listBlockers(projectId: string) {
    return this.req<Blocker[]>(`/api/projects/${projectId}/blockers`);
  }
  listChat(projectId: string) {
    return this.req<ChatMessage[]>(`/api/projects/${projectId}/chat`);
  }

  async startWorkflow(projectId: string, workflowId: string) {
    await this.req(`/api/projects/${projectId}/workflows/${workflowId}`, { method: 'POST' });
  }
  async retryOverviewModule(projectId: string, moduleKey: string) {
    await this.req(`/api/projects/${projectId}/overview/modules/${moduleKey}/retry`, { method: 'POST' });
  }
  async advanceStage(projectId: string) {
    await this.req(`/api/projects/${projectId}/advance`, { method: 'POST' });
  }
  async gotoStage(projectId: string, target: string) {
    await this.req(`/api/projects/${projectId}/stage/${target}`, { method: 'POST' });
  }
  async redoStage(projectId: string, target: string) {
    await this.req(`/api/projects/${projectId}/stage/${target}/redo`, { method: 'POST' });
  }
  async confirmResearch(projectId: string, plan: ResearchPlanInput) {
    await this.req(`/api/projects/${projectId}/research/confirm`, { method: 'POST', body: JSON.stringify({ plan }) });
  }
  async replanResearch(projectId: string, note?: string) {
    await this.req(`/api/projects/${projectId}/research/plan`, { method: 'POST', body: JSON.stringify({ note }) });
  }
  async confirmDueDiligence(projectId: string, plans: { agentId: AgentId; plan: ResearchPlanInput }[]) {
    await this.req(`/api/projects/${projectId}/duediligence/confirm`, { method: 'POST', body: JSON.stringify({ plans }) });
  }
  async replanDueDiligence(projectId: string, note?: string) {
    await this.req(`/api/projects/${projectId}/duediligence/replan`, { method: 'POST', body: JSON.stringify({ note }) });
  }
  async redoDueDiligenceExpert(projectId: string, agentId: AgentId) {
    await this.req(`/api/projects/${projectId}/duediligence/redo/${agentId}`, { method: 'POST' });
  }
  async startFullPipeline(projectId: string) {
    await this.req(`/api/projects/${projectId}/pipeline/full`, { method: 'POST' });
  }
  async stopFullPipeline(projectId: string) {
    await this.req(`/api/projects/${projectId}/pipeline/stop`, { method: 'POST' });
  }

  async stopRun(projectId: string) {
    await this.req(`/api/projects/${projectId}/run/stop`, { method: 'POST' });
  }
  async sendTeamMessage(projectId: string, text: string, mentions?: AgentId[], refs?: MessageRefs) {
    await this.req(`/api/projects/${projectId}/team/messages`, {
      method: 'POST',
      body: JSON.stringify({ text, mentions: mentions ?? [], refs }),
    });
  }
  async sendPrivateMessage(projectId: string, agentId: AgentId, text: string, refs?: MessageRefs) {
    await this.req(`/api/projects/${projectId}/private/${agentId}/messages`, {
      method: 'POST',
      body: JSON.stringify({ text, refs }),
    });
  }
  listConversations(projectId: string) {
    return this.req<Conversation[]>(`/api/projects/${projectId}/conversations`);
  }
  createConversation(projectId: string, title: string, members: AgentId[]) {
    return this.req<Conversation>(`/api/projects/${projectId}/conversations`, {
      method: 'POST',
      body: JSON.stringify({ title, members }),
    });
  }
  async sendConversationMessage(projectId: string, conversationId: string, text: string, mentions?: AgentId[], refs?: MessageRefs) {
    await this.req(`/api/projects/${projectId}/conversations/${conversationId}/messages`, {
      method: 'POST',
      body: JSON.stringify({ text, mentions: mentions ?? [], refs }),
    });
  }
  async deleteConversation(projectId: string, conversationId: string) {
    await this.req(`/api/projects/${projectId}/conversations/${conversationId}`, { method: 'DELETE' });
  }

  getNotes(projectId: string) {
    return this.req<ProjectNotes>(`/api/projects/${projectId}/notes`);
  }
  saveNotes(projectId: string, items: NoteItem[]) {
    return this.req<ProjectNotes>(`/api/projects/${projectId}/notes`, { method: 'PUT', body: JSON.stringify({ items }) });
  }
  addNoteItem(projectId: string, text: string, source?: NoteItem['source']) {
    return this.req<ProjectNotes>(`/api/projects/${projectId}/notes/items`, { method: 'POST', body: JSON.stringify({ text, source }) });
  }
  acceptNotePending(projectId: string, itemId: string, text?: string) {
    return this.req<ProjectNotes>(`/api/projects/${projectId}/notes/pending/${itemId}/accept`, { method: 'POST', body: JSON.stringify({ text }) });
  }
  rejectNotePending(projectId: string, itemId: string) {
    return this.req<ProjectNotes>(`/api/projects/${projectId}/notes/pending/${itemId}/reject`, { method: 'POST' });
  }
  async markNotesSeen(projectId: string) {
    await this.req(`/api/projects/${projectId}/notes/seen`, { method: 'POST' });
  }

  async sendAnalytics(events: { event: string; projectId?: string; sessionId?: string; props?: Record<string, unknown> }[]) {
    if (!events.length || !this.access) return;
    try {
      await fetch(`${this.base}/api/analytics`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.access}` },
        body: JSON.stringify({ events }),
        keepalive: true, // 允许在页面卸载时仍送达
      });
    } catch {
      /* 埋点失败绝不影响用户 */
    }
  }
  async intervene(intervention: Intervention) {
    await this.req(`/api/projects/${intervention.projectId}/interventions`, {
      method: 'POST',
      body: JSON.stringify({ kind: intervention.kind, payload: intervention.payload }),
    });
  }

  getProfile() {
    return this.req<{ name: string; email: string; role: string; avatar: string; orgName: string }>('/api/settings/profile');
  }

  async updateProfile(input: { name: string; orgName?: string; avatar?: string; role?: string }): Promise<User> {
    const r = await this.req<{ user: User }>('/api/settings/profile', { method: 'PUT', body: JSON.stringify(input) });
    this.user = r.user;
    localStorage.setItem(USER_KEY, JSON.stringify(r.user));
    return r.user;
  }

  async changePassword(oldPassword: string, newPassword: string): Promise<void> {
    await this.req('/api/settings/password', { method: 'PUT', body: JSON.stringify({ oldPassword, newPassword }) });
  }

  getCredits() {
    return this.req<import('../client').CreditsData>('/api/settings/credits');
  }
  async getInvestmentPrefs() {
    const r = await this.req<{ markdown: string }>('/api/settings/investment-prefs');
    return r.markdown;
  }
  async updateInvestmentPrefs(markdown: string) {
    const r = await this.req<{ markdown: string }>('/api/settings/investment-prefs', { method: 'PUT', body: JSON.stringify({ markdown }) });
    return r.markdown;
  }
  async getSectors() {
    const r = await this.req<{ sectors: string[] }>('/api/settings/sectors');
    return r.sectors;
  }
  async updateSectors(sectors: string[]) {
    const r = await this.req<{ sectors: string[] }>('/api/settings/sectors', { method: 'PUT', body: JSON.stringify({ sectors }) });
    return r.sectors;
  }

  getKnowledgeBase() {
    return this.req<import('../client').KbData>('/api/kb');
  }

  subscribe(projectId: string, handler: EventHandler): Unsubscribe {
    const ws = new WebSocket(`${this.wsBase}/ws?projectId=${projectId}&token=${encodeURIComponent(this.access)}`);
    ws.onmessage = (ev) => {
      try {
        const data = JSON.parse(ev.data);
        if (data.type === 'hello-ok') return; // 握手确认，非业务事件
        handler(data as AgentEvent);
      } catch {
        /* ignore */
      }
    };
    return () => {
      try {
        ws.close();
      } catch {
        /* ignore */
      }
    };
  }
}
