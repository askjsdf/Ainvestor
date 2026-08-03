/**
 * 统一聊天输入栏：团队群聊 + 专家私聊共用。
 * UX1 多行输入：Enter 发送、Shift+Enter 换行、输入法选词时 Enter 不发送（isComposing）。
 * UX9 @ 提及：输入 @ 弹出可 @ 的 agent 列表（仅团队群聊）。
 * UX10 文件引用：回形针选择"上传资料 + AI 报告"，其内容随消息带入 agent 上下文。
 */
import { useMemo, useRef, useState } from 'react';
import { Send, Paperclip, FileText, FileBarChart2, X } from 'lucide-react';
import { AGENT_LIST, type AgentId } from '@ainvestor/shared';
import { useWorkstationStore } from '@/store/workstationStore';
import type { MessageRefs } from '@/services/client';
import { agentAvatar } from '@/lib/avatar';
import { useT } from '@/i18n';

interface Props {
  onSend: (text: string, mentions: AgentId[], refs?: MessageRefs) => void;
  placeholder?: string;
  /** 是否启用 @ 提及（团队群聊启用；私聊关闭） */
  enableMentions?: boolean;
  /** 紧凑模式（私聊侧栏） */
  compact?: boolean;
}

/** 从文本解析 @提及（匹配昵称/显示名/职位），返回命中的 agentId */
function parseMentions(text: string): AgentId[] {
  if (!text.includes('@')) return [];
  const hits: AgentId[] = [];
  for (const a of AGENT_LIST) {
    const names = [a.nickname, a.displayName, a.roleCh.split('（')[0]];
    if (names.some((n) => n && text.includes(`@${n}`))) hits.push(a.id);
  }
  return hits;
}

export function ChatComposer({ onSend, placeholder, enableMentions = false, compact = false }: Props) {
  const t = useT();
  const [text, setText] = useState('');
  const [refSources, setRefSources] = useState<string[]>([]);
  const [refReports, setRefReports] = useState<string[]>([]);
  const [mentionOpen, setMentionOpen] = useState(false);
  const [mentionQuery, setMentionQuery] = useState('');
  const [pickerOpen, setPickerOpen] = useState(false);
  const taRef = useRef<HTMLTextAreaElement>(null);

  const sources = useWorkstationStore((s) => s.sources);
  const reports = useWorkstationStore((s) => s.reports);
  const readyReports = useMemo(
    () => reports.filter((r) => r.status === 'ready' && (r.isLatest ?? true)),
    [reports],
  );

  const mentionCandidates = useMemo(() => {
    if (!enableMentions || !mentionOpen) return [];
    const q = mentionQuery.toLowerCase();
    return AGENT_LIST.filter((a) =>
      [a.nickname, a.displayName, a.roleCh].some((n) => n?.toLowerCase().includes(q)),
    ).slice(0, 6);
  }, [enableMentions, mentionOpen, mentionQuery]);

  const refCount = refSources.length + refReports.length;

  const updateMentionState = (value: string, caret: number) => {
    if (!enableMentions) return;
    const before = value.slice(0, caret);
    const m = before.match(/(?:^|\s)@(\S*)$/);
    if (m) {
      setMentionOpen(true);
      setMentionQuery(m[1]);
    } else {
      setMentionOpen(false);
    }
  };

  const pickMention = (a: (typeof AGENT_LIST)[number]) => {
    const ta = taRef.current;
    const caret = ta?.selectionStart ?? text.length;
    const before = text.slice(0, caret).replace(/(?:^|\s)@(\S*)$/, (full) => {
      const lead = full.startsWith('@') ? '' : full[0];
      return `${lead}@${a.nickname} `;
    });
    const after = text.slice(caret);
    setText(before + after);
    setMentionOpen(false);
    setTimeout(() => ta?.focus(), 0);
  };

  const toggle = (arr: string[], set: (v: string[]) => void, id: string) =>
    set(arr.includes(id) ? arr.filter((x) => x !== id) : [...arr, id]);

  const submit = () => {
    const t = text.trim();
    if (!t) return;
    const refs: MessageRefs | undefined =
      refCount > 0 ? { sources: refSources, reports: refReports } : undefined;
    onSend(t, parseMentions(t), refs);
    setText('');
    setRefSources([]);
    setRefReports([]);
    setMentionOpen(false);
    setPickerOpen(false);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // 输入法选词中：任何 Enter 都不触发发送
    if (e.nativeEvent.isComposing) return;
    if (mentionOpen && mentionCandidates.length && e.key === 'Enter') {
      e.preventDefault();
      pickMention(mentionCandidates[0]);
      return;
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submit();
    }
    // Shift+Enter 默认换行，不处理
  };

  const nameOf = (id: string) => sources.find((s) => s.id === id)?.name ?? t('chat.file');
  const titleOf = (id: string) => reports.find((r) => r.id === id)?.title ?? t('chat.report');

  return (
    <div className="relative">
      {/* 引用文件 chips */}
      {refCount > 0 && (
        <div className="mb-1.5 flex flex-wrap gap-1.5">
          {refSources.map((id) => (
            <span key={id} className="ios26-chip inline-flex items-center gap-1 rounded-[9px] px-2 py-0.5 text-[11px] font-semibold">
              <FileText size={11} className="text-neutral-400" />
              {nameOf(id)}
              <button onClick={() => toggle(refSources, setRefSources, id)} className="ml-0.5 text-neutral-400 hover:text-neutral-700">
                <X size={11} />
              </button>
            </span>
          ))}
          {refReports.map((id) => (
            <span key={id} className="ios26-chip inline-flex items-center gap-1 rounded-[9px] px-2 py-0.5 text-[11px] font-semibold">
              <FileBarChart2 size={11} className="text-neutral-400" />
              {titleOf(id)}
              <button onClick={() => toggle(refReports, setRefReports, id)} className="ml-0.5 text-neutral-400 hover:text-neutral-700">
                <X size={11} />
              </button>
            </span>
          ))}
        </div>
      )}

      {/* @ 提及下拉 */}
      {mentionOpen && mentionCandidates.length > 0 && (
        <div className="ios26-menu absolute bottom-full left-0 z-50 mb-2 w-64 overflow-hidden rounded-[14px] py-1">
          {mentionCandidates.map((a) => (
            <button
              key={a.id}
              onClick={() => pickMention(a)}
              className="flex w-full items-center gap-2.5 px-3 py-1.5 text-left hover:bg-black/[0.05] dark:hover:bg-white/10"
            >
              <img src={agentAvatar(a.avatarSeed)} className="h-6 w-6 rounded-full object-contain" />
              <div className="min-w-0">
                <div className="truncate text-xs font-bold text-[var(--ios26-text)]">{t('agent.' + a.id)}</div>
                <div className="truncate text-[10px] text-[var(--ios26-muted)]">{t('agent.' + a.id)}</div>
              </div>
            </button>
          ))}
        </div>
      )}

      {/* 文件引用选择器 */}
      {pickerOpen && (
        <div className="ios26-menu absolute bottom-full right-0 z-50 mb-2 max-h-72 w-72 overflow-y-auto custom-scrollbar rounded-[14px] py-1.5">
          <div className="px-3 py-1 text-[10px] font-bold uppercase tracking-wide text-[var(--ios26-muted)]">{t('chat.uploadedFiles')}</div>
          {sources.length === 0 && <div className="px-3 py-1 text-[11px] text-[var(--ios26-muted)]">{t('chat.noFiles')}</div>}
          {sources.map((s) => (
            <button
              key={s.id}
              onClick={() => toggle(refSources, setRefSources, s.id)}
              className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-black/[0.05] dark:hover:bg-white/10"
            >
              <input type="checkbox" readOnly checked={refSources.includes(s.id)} className="accent-black" />
              <FileText size={12} className="text-neutral-400" />
              <span className="truncate text-xs text-[var(--ios26-text)]">{s.name}</span>
            </button>
          ))}
          <div className="mt-1 px-3 py-1 text-[10px] font-bold uppercase tracking-wide text-[var(--ios26-muted)]">{t('chat.aiReports')}</div>
          {readyReports.length === 0 && <div className="px-3 py-1 text-[11px] text-[var(--ios26-muted)]">{t('chat.noReports')}</div>}
          {readyReports.map((r) => (
            <button
              key={r.id}
              onClick={() => toggle(refReports, setRefReports, r.id)}
              className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-black/[0.05] dark:hover:bg-white/10"
            >
              <input type="checkbox" readOnly checked={refReports.includes(r.id)} className="accent-black" />
              <FileBarChart2 size={12} className="text-neutral-400" />
              <span className="truncate text-xs text-[var(--ios26-text)]">{r.title}</span>
            </button>
          ))}
        </div>
      )}

      <div className={`ios26-command flex items-end gap-2 rounded-[16px] px-3 ${compact ? 'py-1' : 'py-1.5'}`}>
        <textarea
          ref={taRef}
          value={text}
          rows={1}
          onChange={(e) => {
            setText(e.target.value);
            updateMentionState(e.target.value, e.target.selectionStart ?? e.target.value.length);
          }}
          onKeyDown={onKeyDown}
          placeholder={placeholder ?? t('chat.composerPlaceholder')}
          className={`max-h-32 flex-1 resize-none self-center bg-transparent py-1.5 font-medium text-[var(--ios26-text)] outline-none placeholder:text-neutral-400 ${
            compact ? 'text-xs' : 'text-sm'
          }`}
        />
        <button
          onClick={() => {
            setPickerOpen((v) => !v);
            setMentionOpen(false);
          }}
          title={t('chat.refFilesTitle')}
          className={`ios26-icon-button rounded-[10px] p-1.5 ${refCount > 0 ? 'text-black dark:text-white' : 'text-neutral-500'}`}
        >
          <Paperclip size={compact ? 14 : 16} />
        </button>
        <button
          onClick={submit}
          disabled={!text.trim()}
          className={`ios26-primary rounded-[11px] transition-all disabled:opacity-40 ${compact ? 'p-1.5' : 'p-2'}`}
        >
          <Send size={compact ? 12 : 15} />
        </button>
      </div>
    </div>
  );
}
