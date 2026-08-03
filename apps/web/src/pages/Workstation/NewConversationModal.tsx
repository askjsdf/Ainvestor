/**
 * 新建对话弹窗：勾选若干专家 + 可选标题，开启一个自定义群聊。
 * 面向"专家"（排除会议秘书与投资总监这类协调角色）。至少选 1 位。
 */
import { useMemo, useState } from 'react';
import { X, Check } from 'lucide-react';
import { AGENT_LIST, type AgentId } from '@ainvestor/shared';
import { useWorkstationStore } from '@/store/workstationStore';
import { agentAvatar } from '@/lib/avatar';
import { useT } from '@/i18n';

const EXCLUDED: AgentId[] = ['meeting_manager', 'investment_director'];

export function NewConversationModal({ onClose, onCreated }: { onClose: () => void; onCreated?: () => void }) {
  const t = useT();
  const createConversation = useWorkstationStore((s) => s.createConversation);
  const [selected, setSelected] = useState<AgentId[]>([]);
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);

  const experts = useMemo(() => AGENT_LIST.filter((a) => !EXCLUDED.includes(a.id)), []);
  const toggle = (id: AgentId) =>
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  const submit = async () => {
    if (!selected.length || busy) return;
    setBusy(true);
    try {
      await createConversation(title.trim(), selected);
      onCreated?.(); // 创建后切到聊天视图并进入该会话
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/30 p-4 backdrop-blur-sm" onClick={onClose}>
      <div className="ios26-card w-full max-w-lg overflow-hidden rounded-[20px]" onClick={(e) => e.stopPropagation()}>
        {/* 头 */}
        <div className="flex items-center justify-between border-b border-black/5 px-5 py-3.5 dark:border-white/10">
          <div>
            <h3 className="text-[15px] font-black text-[var(--ios26-text)]">{t('newconv.title')}</h3>
            <p className="mt-0.5 text-[11px] text-[var(--ios26-muted)]">{t('newconv.subtitle')}</p>
          </div>
          <button onClick={onClose} className="ios26-icon-button rounded-[10px] p-1.5 text-neutral-400"><X size={16} /></button>
        </div>

        {/* 标题 */}
        <div className="px-5 pt-4">
          <label className="text-[11px] font-bold uppercase tracking-wide text-[var(--ios26-muted)]">{t('newconv.titleLabel')}</label>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={t('newconv.titlePlaceholder')}
            className="ios26-command mt-1.5 w-full rounded-[12px] px-3 py-2 text-sm font-medium text-[var(--ios26-text)] outline-none placeholder:text-neutral-400"
          />
        </div>

        {/* 专家多选 */}
        <div className="px-5 pb-2 pt-4">
          <label className="text-[11px] font-bold uppercase tracking-wide text-[var(--ios26-muted)]">{t('newconv.members', { n: selected.length })}</label>
          <div className="mt-2 grid max-h-64 grid-cols-2 gap-1.5 overflow-y-auto custom-scrollbar">
            {experts.map((a) => {
              const on = selected.includes(a.id);
              return (
                <button
                  key={a.id}
                  onClick={() => toggle(a.id)}
                  className={`flex items-center gap-2 rounded-[12px] border px-2.5 py-2 text-left transition-all ${
                    on ? 'border-black bg-black/[0.04] dark:border-white dark:bg-white/10' : 'border-black/10 hover:border-black/20 dark:border-white/10'
                  }`}
                >
                  <img src={agentAvatar(a.avatarSeed)} className="h-7 w-7 flex-shrink-0 rounded-full object-contain" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs font-bold text-[var(--ios26-text)]">{t('agent.' + a.id)}</div>
                  </div>
                  {on && <Check size={14} className="flex-shrink-0 text-black dark:text-white" />}
                </button>
              );
            })}
          </div>
        </div>

        {/* 底 */}
        <div className="flex items-center justify-end gap-2 border-t border-black/5 px-5 py-3 dark:border-white/10">
          <button onClick={onClose} className="ios26-chip rounded-[11px] px-3.5 py-2 text-[13px] font-bold text-neutral-500">{t('common.cancel')}</button>
          <button
            onClick={() => void submit()}
            disabled={!selected.length || busy}
            className="ios26-primary rounded-[11px] px-4 py-2 text-[13px] font-bold transition-all disabled:opacity-40"
          >
            {busy ? t('newconv.creating') : t('newconv.start')}
          </button>
        </div>
      </div>
    </div>
  );
}
