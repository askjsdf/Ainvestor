import { useEffect, useRef, useState } from 'react';
import { User as UserIcon, Coins, Check, ServerCog, Camera, KeyRound, Loader2 } from 'lucide-react';
import { useAppStore } from '@/store/appStore';
import { userAvatar } from '@/lib/avatar';
import { client } from '@/services';
import type { LlmMode, CreditsData } from '@/services/client';

type Section = 'profile' | 'credits' | 'model';

const NAV: { id: Section; label: string; icon: typeof UserIcon }[] = [
  { id: 'profile', label: '个人资料', icon: UserIcon },
  { id: 'credits', label: '积分', icon: Coins },
  { id: 'model', label: '模型设置', icon: ServerCog },
];

const ROLE_LABEL: Record<string, string> = {
  im: '投资经理 (IM)',
  partner: '合伙人',
  admin: '管理员',
  founder: '创始人',
};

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
        {section === 'credits' && <CreditsSection />}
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

/** 把用户选中的图片压缩成 128px 的 dataURL（避免大图直接入库） */
function fileToAvatarDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      const size = 128;
      const cv = document.createElement('canvas');
      cv.width = size;
      cv.height = size;
      const ctx = cv.getContext('2d');
      if (!ctx) return reject(new Error('no ctx'));
      const s = Math.min(img.width, img.height);
      ctx.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, size, size);
      resolve(cv.toDataURL('image/jpeg', 0.82));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('bad image')); };
    img.src = url;
  });
}

function ProfileSection() {
  const user = useAppStore((s) => s.user);
  const setUser = useAppStore((s) => s.setUser);
  const [name, setName] = useState(user?.name ?? '');
  const [orgName, setOrgName] = useState('');
  const [avatar, setAvatar] = useState(user?.avatar ?? '');
  const [saved, setSaved] = useState(false);
  const [pwOpen, setPwOpen] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let alive = true;
    client.getProfile().then((p) => {
      if (!alive) return;
      setName(p.name);
      setOrgName(p.orgName);
      setAvatar(p.avatar);
    }).catch(() => {});
    return () => { alive = false; };
  }, []);

  const pickAvatar = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (fileRef.current) fileRef.current.value = '';
    if (!f) return;
    try {
      setAvatar(await fileToAvatarDataUrl(f));
    } catch {
      alert('图片处理失败，请换一张');
    }
  };

  const save = async () => {
    const updated = await client.updateProfile({ name, orgName, avatar });
    setUser(updated);
    setSaved(true);
    setTimeout(() => setSaved(false), 1500);
  };

  return (
    <>
      <Card title="个人资料" desc="管理你的账户信息">
        <div className="flex items-center gap-4">
          <div className="relative">
            <img
              src={userAvatar(avatar)}
              className="h-16 w-16 rounded-[18px] border border-black/10 bg-white object-cover"
            />
            <button
              onClick={() => fileRef.current?.click()}
              title="上传头像"
              className="absolute -bottom-1 -right-1 flex h-6 w-6 items-center justify-center rounded-full bg-black text-white shadow dark:bg-white dark:text-black"
            >
              <Camera size={12} />
            </button>
            <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={pickAvatar} />
          </div>
          <button onClick={() => fileRef.current?.click()} className="ios26-chip rounded-[12px] px-3 py-2 text-xs font-bold hover:bg-black/5">
            更换头像
          </button>
        </div>
        <div className="mt-5 grid grid-cols-2 gap-4">
          <Field label="显示名称">
            <input value={name} onChange={(e) => setName(e.target.value)} className={inputCls} />
          </Field>
          <Field label="邮箱地址（注册邮箱）">
            <input value={user?.email ?? ''} disabled className={`${inputCls} text-neutral-400`} />
          </Field>
          <Field label="角色">
            <input value={ROLE_LABEL[user?.role ?? ''] ?? user?.role ?? ''} disabled className={`${inputCls} text-neutral-400`} />
          </Field>
          <Field label="所属机构">
            <input value={orgName} onChange={(e) => setOrgName(e.target.value)} placeholder="填写你的机构名称" className={inputCls} />
          </Field>
        </div>
        <div className="mt-5 flex items-center gap-3">
          <SaveButton saved={saved} onClick={save} />
          <button
            onClick={() => setPwOpen(true)}
            className="ios26-chip flex items-center gap-1.5 rounded-[14px] px-4 py-2.5 text-sm font-bold hover:bg-black/5"
          >
            <KeyRound size={15} /> 修改密码
          </button>
        </div>
      </Card>
      {pwOpen && <PasswordModal onClose={() => setPwOpen(false)} />}
    </>
  );
}

function PasswordModal({ onClose }: { onClose: () => void }) {
  const [oldPw, setOldPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async () => {
    setError('');
    if (newPw.length < 4) return setError('新密码至少 4 位');
    if (newPw !== confirm) return setError('两次输入的新密码不一致');
    setBusy(true);
    try {
      await client.changePassword(oldPw, newPw);
      onClose();
    } catch {
      setError('修改失败：当前密码可能不正确');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-white/20 p-4 backdrop-blur-xl">
      <div className="ios26-card w-full max-w-sm rounded-[22px] p-6">
        <h2 className="text-base font-black text-black">修改密码</h2>
        <div className="mt-4 space-y-3">
          <Field label="当前密码">
            <input type="password" value={oldPw} onChange={(e) => setOldPw(e.target.value)} className={inputCls} />
          </Field>
          <Field label="新密码">
            <input type="password" value={newPw} onChange={(e) => setNewPw(e.target.value)} className={inputCls} />
          </Field>
          <Field label="确认新密码">
            <input type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} className={inputCls} />
          </Field>
        </div>
        {error && <p className="mt-3 text-xs text-red-600">{error}</p>}
        <div className="mt-5 flex gap-3">
          <button onClick={onClose} className="flex-1 rounded-[14px] bg-neutral-100 py-2.5 text-sm font-bold text-neutral-700 hover:bg-neutral-200">取消</button>
          <button onClick={submit} disabled={busy || !oldPw || !newPw} className="ios26-primary flex-1 rounded-[14px] py-2.5 text-sm font-bold disabled:opacity-50">
            {busy ? '提交中…' : '确认修改'}
          </button>
        </div>
      </div>
    </div>
  );
}

function CreditsSection() {
  const [data, setData] = useState<CreditsData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    client.getCredits().then((d) => alive && setData(d)).catch(() => {}).finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, []);

  const fmtTime = (iso: string) => new Date(iso).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  const reasonLabel = (r: string) => (r.startsWith('report') ? `生成报告${r.includes(':') ? ` · ${r.split(':').slice(1).join(':')}` : ''}` : r === 'grant' ? '充值' : r);
  const low = (data?.balance ?? 0) < 5;

  return (
    <Card title="积分" desc="每产出一份分析报告消耗 5 积分；余额少于 5 时将无法继续操作">
      {loading ? (
        <div className="flex h-24 items-center justify-center text-neutral-400"><Loader2 className="animate-spin" /></div>
      ) : (
        <>
          <div className="ios26-card-subtle flex items-end justify-between rounded-[16px] p-5">
            <div>
              <p className="text-xs font-semibold text-neutral-400">当前余额</p>
              <p className={`mt-1 text-4xl font-black ${low ? 'text-red-500' : 'text-black'}`}>{data?.balance ?? 0}</p>
              <p className="mt-0.5 text-xs text-neutral-400">≈ 可再生成 {Math.max(0, Math.floor((data?.balance ?? 0) / 5))} 份报告</p>
            </div>
            <div className="text-right">
              {low && <p className="mb-1 text-xs font-bold text-red-500">积分不足，请联系客服充值</p>}
              <span className="ios26-chip rounded-[10px] px-3 py-1.5 text-xs font-bold text-neutral-500">联系客服充值</span>
            </div>
          </div>

          <p className="mb-2 mt-6 text-xs font-bold text-neutral-500">消费明细</p>
          {data && data.ledger.length > 0 ? (
            <div className="space-y-0">
              {data.ledger.map((l) => (
                <div key={l.id} className="flex items-center justify-between border-b border-black/5 py-2.5 last:border-b-0 dark:border-white/8">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-neutral-700 dark:text-neutral-200">{reasonLabel(l.reason)}</p>
                    <p className="text-[10px] text-neutral-400">{fmtTime(l.createdAt)}</p>
                  </div>
                  <div className="flex flex-shrink-0 items-center gap-3">
                    <span className={`text-sm font-black ${l.delta < 0 ? 'text-neutral-700 dark:text-neutral-200' : 'text-emerald-600'}`}>
                      {l.delta > 0 ? `+${l.delta}` : l.delta}
                    </span>
                    <span className="w-14 text-right text-xs text-neutral-400">余 {l.balanceAfter}</span>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="ios26-card-subtle rounded-[14px] border-dashed py-8 text-center text-xs text-neutral-400">暂无消费记录</div>
          )}
        </>
      )}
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
