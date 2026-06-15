import { useEffect, useState } from 'react';
import { User as UserIcon, Users, BarChart3, Check, ServerCog } from 'lucide-react';
import { useAppStore } from '@/store/appStore';
import { agentAvatar, userAvatar } from '@/lib/avatar';
import { client } from '@/services';
import type { LlmMode } from '@/services/client';

type Section = 'profile' | 'team' | 'usage' | 'model';

const NAV: { id: Section; label: string; icon: typeof UserIcon }[] = [
  { id: 'profile', label: '个人资料', icon: UserIcon },
  { id: 'team', label: '团队与权限', icon: Users },
  { id: 'usage', label: '系统用量', icon: BarChart3 },
  { id: 'model', label: '模型设置', icon: ServerCog },
];

export function SettingsPage() {
  const [section, setSection] = useState<Section>('profile');

  return (
    <div className="mx-auto flex h-full max-w-5xl gap-6 px-5 py-5">
      {/* 左侧子导航 */}
      <nav className="w-48 flex-shrink-0">
        <h1 className="mb-5 text-[26px] font-black text-black">设置</h1>
        <div className="space-y-1">
          {NAV.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              onClick={() => setSection(id)}
              className={`flex w-full items-center gap-2.5 rounded-[14px] px-3 py-2.5 text-sm font-semibold transition-colors ${
                section === id ? 'ios26-segment-active' : 'text-neutral-500 hover:bg-black/5'
              }`}
            >
              <Icon size={16} className={section === id ? 'text-black' : 'text-neutral-400'} />
              {label}
            </button>
          ))}
        </div>
      </nav>

      {/* 右侧内容 */}
      <div className="flex-1 overflow-y-auto custom-scrollbar pb-8">
        {section === 'profile' && <ProfileSection />}
        {section === 'team' && <TeamSection />}
        {section === 'usage' && <UsageSection />}
        {section === 'model' && <ModelSection />}
      </div>
    </div>
  );
}

function Card({ title, desc, children }: { title: string; desc?: string; children: React.ReactNode }) {
  return (
    <div className="ios26-card mb-5 rounded-[22px] p-6">
      <h2 className="text-base font-black text-black">{title}</h2>
      {desc && <p className="mt-0.5 text-xs text-neutral-400">{desc}</p>}
      <div className="mt-4">{children}</div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="mb-1.5 block text-xs font-semibold text-neutral-500">{label}</label>
      {children}
    </div>
  );
}

const inputCls =
  'ios26-input w-full rounded-[14px] px-3 py-2.5 text-sm font-medium text-neutral-900 outline-none';

function SaveButton({ saved, onClick }: { saved: boolean; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className="ios26-primary flex items-center gap-1.5 rounded-[14px] px-4 py-2.5 text-sm font-bold"
    >
      {saved ? (
        <>
          <Check size={15} /> 已保存
        </>
      ) : (
        '保存更改'
      )}
    </button>
  );
}

function ProfileSection() {
  const user = useAppStore((s) => s.user);
  const setUser = useAppStore((s) => s.setUser);
  const [name, setName] = useState(user?.name ?? '');
  const [email, setEmail] = useState(user?.email ?? '');
  const [saved, setSaved] = useState(false);
  const save = async () => {
    const updated = await client.updateProfile(name);
    setUser(updated);
    setSaved(true);
    setTimeout(() => setSaved(false), 1500);
  };

  return (
    <Card title="个人资料" desc="管理你的账户信息">
      <div className="flex items-center gap-4">
        <img
          src={userAvatar(user?.name)}
          className="h-16 w-16 rounded-[18px] border border-black/10 bg-white object-cover"
        />
          <button className="ios26-chip rounded-[12px] px-3 py-2 text-xs font-bold hover:bg-black/5">
            更换头像
          </button>
      </div>
      <div className="mt-5 grid grid-cols-2 gap-4">
        <Field label="显示名称">
          <input value={name} onChange={(e) => setName(e.target.value)} className={inputCls} />
        </Field>
        <Field label="邮箱地址">
          <input value={email} onChange={(e) => setEmail(e.target.value)} className={inputCls} />
        </Field>
        <Field label="角色">
          <input value="投资经理 (IM)" disabled className={`${inputCls} text-neutral-400`} />
        </Field>
        <Field label="所属机构">
          <input value="远见创投 (Foresight Capital)" disabled className={`${inputCls} text-neutral-400`} />
        </Field>
      </div>
      <div className="mt-5">
        <SaveButton saved={saved} onClick={save} />
      </div>
    </Card>
  );
}

const TEAM = [
  { name: '李明 (Jordan)', role: '投资经理', access: '管理员' },
  { name: '王琳', role: '合伙人', access: '可编辑' },
  { name: '张伟', role: '分析师', access: '可编辑' },
  { name: '陈博士', role: '行业顾问', access: '只读' },
];

function TeamSection() {
  return (
    <Card title="团队与权限" desc="管理机构成员与访问权限">
      <div className="space-y-2">
        {TEAM.map((m) => (
          <div key={m.name} className="ios26-card-subtle flex items-center justify-between rounded-[14px] px-3 py-2.5">
            <div className="flex items-center gap-3">
              <img src={agentAvatar(m.name)} className="h-8 w-8 rounded-full object-contain" />
              <div>
                <p className="text-sm font-bold text-neutral-700">{m.name}</p>
                <p className="text-xs text-neutral-400">{m.role}</p>
              </div>
            </div>
            <span
              className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${
                m.access === '管理员'
                  ? 'bg-neutral-100 text-black'
                  : m.access === '可编辑'
                    ? 'bg-neutral-100 text-neutral-600'
                    : 'bg-neutral-100 text-neutral-400'
              }`}
            >
              {m.access}
            </span>
          </div>
        ))}
      </div>
      <button className="ios26-card-subtle mt-4 rounded-[14px] border-dashed px-4 py-2 text-sm font-semibold text-neutral-500 hover:border-black/20 hover:text-black">
        + 邀请成员
      </button>
    </Card>
  );
}

function UsageSection() {
  const stats = [
    { label: '本月 Token 用量', value: '1.24M', hint: '较上月 +12%' },
    { label: '预估成本', value: '¥ 386', hint: '本月累计' },
    { label: '活跃项目', value: '5', hint: '正在分析' },
    { label: '生成报告数', value: '23', hint: '累计产出' },
  ];
  return (
    <Card title="系统用量" desc="本机构的 AI 资源消耗概览">
      <div className="grid grid-cols-2 gap-4">
        {stats.map((s) => (
          <div key={s.label} className="ios26-card-subtle rounded-[16px] p-4">
            <p className="text-xs font-semibold text-neutral-400">{s.label}</p>
            <p className="mt-1 text-2xl font-black text-black">{s.value}</p>
            <p className="text-xs text-neutral-400">{s.hint}</p>
          </div>
        ))}
      </div>
    </Card>
  );
}

function ModelSection() {
  const [mode, setMode] = useState<LlmMode>('local');
  const [provider, setProvider] = useState('lm-studio');
  const [model, setModel] = useState('qwen/qwen3.6-35b-a3b');
  const [apiKey, setApiKey] = useState('');
  const [baseUrl, setBaseUrl] = useState('http://127.0.0.1:1234/v1');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let isMounted = true;
    const load = async () => {
      try {
        const cfg = await client.getModelConfig();
        if (!isMounted) return;
        setMode(cfg.mode === 'cloud' ? 'cloud' : 'local');
        setProvider(cfg.provider || 'lm-studio');
        setModel(cfg.model || 'qwen/qwen3.6-35b-a3b');
        setApiKey(cfg.apiKey || '');
        setBaseUrl(cfg.baseUrl || cfg.baseURL || 'http://127.0.0.1:1234/v1');
      } catch {
        setError('读取模型配置失败（已使用默认值）');
      }
    };
    load();
    return () => {
      isMounted = false;
    };
  }, []);

  const saveModel = async () => {
    setSaving(true);
    setError('');
    try {
      await client.updateModelConfig({
        mode,
        provider,
        model,
        apiKey,
        baseUrl,
      });
      setSaved(true);
      setTimeout(() => setSaved(false), 1600);
    } catch {
      setError('保存失败：请确认后端服务和 /api/settings/model 可用');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card title="模型设置" desc="前端可直接配置当前机构的模型参数，提交后后端会立即热切换">
      <div className="grid gap-4">
        <Field label="运行模式">
          <div className="grid grid-cols-2 gap-2">
            <button
              className={`ios26-input rounded-[14px] px-3 py-2 text-sm text-left ${
                mode === 'local' ? 'border-black/20 bg-black/[0.04] font-bold' : 'text-neutral-500'
              }`}
              type="button"
              onClick={() => setMode('local')}
            >
              本地模型（LM Studio）
            </button>
            <button
              className={`ios26-input rounded-[14px] px-3 py-2 text-sm text-left ${
                mode === 'cloud' ? 'border-black/20 bg-black/[0.04] font-bold' : 'text-neutral-500'
              }`}
              type="button"
              onClick={() => setMode('cloud')}
            >
              云端模型（OpenAI 兼容）
            </button>
          </div>
        </Field>
        <Field label="Provider">
          <input value={provider} onChange={(e) => setProvider(e.target.value)} className={inputCls} />
        </Field>
        <Field label="模型名">
          <input value={model} onChange={(e) => setModel(e.target.value)} className={inputCls} />
        </Field>
        <Field label="Base URL">
          <input value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} className={inputCls} />
        </Field>
        <Field label="API Key">
          <input
            type="password"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            className={inputCls}
            placeholder={mode === 'local' ? '本地模型可留空' : '输入云端模型密钥'}
          />
        </Field>
      </div>
      <div className="mt-4 flex items-center gap-3">
        <button
          disabled={saving}
          className="ios26-primary flex items-center gap-1.5 rounded-[14px] px-4 py-2.5 text-sm font-bold disabled:opacity-50"
          onClick={saveModel}
        >
          {saved ? (
            <>
              <Check size={15} /> 已保存
            </>
          ) : saving ? (
            '保存中...'
          ) : (
            '保存'
          )}
        </button>
        {error && <span className="text-sm text-red-600">{error}</span>}
      </div>
    </Card>
  );
}
