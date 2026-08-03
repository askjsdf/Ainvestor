import { useEffect, useRef, useState } from 'react';
import { User as UserIcon, Coins, Check, ServerCog, Camera, KeyRound, Loader2, Compass, Tags, X, Plus, Cpu, Sparkles, Lock, WifiOff } from 'lucide-react';
import { useAppStore } from '@/store/appStore';
import { userAvatar } from '@/lib/avatar';
import { client } from '@/services';
import type { CreditsData } from '@/services/client';
import { Markdown } from '@/components/Markdown';
import { PRIVACY_POLICY_MD, PRIVACY_UPDATED } from '@/content/privacyPolicy';
import { useT } from '@/i18n';

type Section = 'profile' | 'prefs' | 'sectors' | 'credits' | 'model';

// label 存 i18n key，渲染处用 t(label)（模块作用域不能用 hook）
const NAV: { id: Section; label: string; icon: typeof UserIcon }[] = [
  { id: 'profile', label: 'settings.tabProfile', icon: UserIcon },
  { id: 'prefs', label: 'settings.tabPrefs', icon: Compass },
  { id: 'sectors', label: 'settings.tabSectors', icon: Tags },
  { id: 'credits', label: 'settings.tabCredits', icon: Coins },
  { id: 'model', label: 'settings.tabModel', icon: ServerCog },
];

// value 存 i18n key，渲染处用 t()
const ROLE_LABEL: Record<string, string> = {
  im: 'settings.roleIm',
  partner: 'settings.rolePartner',
  admin: 'settings.roleAdmin',
  founder: 'settings.roleFounder',
};

export function SettingsPage() {
  const t = useT();
  const [section, setSection] = useState<Section>('profile');

  return (
    <div className="mx-auto flex h-full max-w-5xl gap-6 px-5 py-5">
      {/* 左侧子导航 */}
      <nav className="w-48 flex-shrink-0">
        <h1 className="mb-5 text-[26px] font-black text-black">{t('common.settings')}</h1>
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
              {t(label)}
            </button>
          ))}
        </div>
      </nav>

      {/* 右侧内容 */}
      <div className="flex-1 overflow-y-auto custom-scrollbar pb-8">
        {section === 'profile' && <ProfileSection />}
        {section === 'prefs' && <PrefsSection />}
        {section === 'sectors' && <SectorsSection />}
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

/** 隐私协议弹窗：个人资料页「《用户隐私协议》」链接触发，与注册页共用同一份文案 */
function PrivacyModal({ onClose }: { onClose: () => void }) {
  const t = useT();
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-sm" onClick={onClose}>
      <div className="ios26-card relative flex max-h-[82vh] w-full max-w-2xl flex-col rounded-[24px]" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-black/5 px-6 py-4">
          <div>
            <h3 className="text-lg font-black text-black">{t('settings.privacyTitle')}</h3>
            <p className="mt-0.5 text-xs text-neutral-400">{t('settings.privacyUpdated', { d: PRIVACY_UPDATED })}</p>
          </div>
          <button onClick={onClose} className="rounded-full p-1 text-neutral-400 transition-colors hover:bg-black/5 hover:text-black">
            <X size={18} />
          </button>
        </div>
        <div className="overflow-y-auto custom-scrollbar px-6 py-4">
          <Markdown content={PRIVACY_POLICY_MD} />
        </div>
      </div>
    </div>
  );
}

/** 赛道管理：账号级赛道记忆（新建项目输入过的赛道），可增删 */
function SectorsSection() {
  const t = useT();
  const [list, setList] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [input, setInput] = useState('');

  useEffect(() => {
    client.getSectors().then((v) => { setList(v); setLoading(false); }).catch(() => setLoading(false));
  }, []);

  const persist = (next: string[]) => {
    setList(next); // 乐观更新
    void client.updateSectors(next).then(setList).catch(() => {});
  };
  const add = () => {
    const n = input.trim();
    if (!n) return;
    if (list.some((s) => s.toLowerCase() === n.toLowerCase())) { setInput(''); return; }
    persist([...list, n]);
    setInput('');
  };
  const remove = (s: string) => persist(list.filter((x) => x !== s));

  return (
    <Card title={t('settings.tabSectors')} desc={t('settings.sectorsDesc')}>
      {loading ? (
        <div className="flex items-center gap-2 py-8 text-sm text-neutral-400"><Loader2 size={16} className="animate-spin" /> {t('common.loading')}</div>
      ) : (
        <div className="space-y-4">
          <div className="flex items-center gap-2">
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') add(); }}
              placeholder={t('settings.sectorAddPlaceholder')}
              className="ios26-input flex-1 rounded-[12px] px-3 py-2 text-sm font-medium text-neutral-900 outline-none placeholder:text-neutral-400"
            />
            <button onClick={add} disabled={!input.trim()} className="ios26-primary flex items-center gap-1 rounded-[12px] px-3 py-2 text-sm font-bold disabled:opacity-50">
              <Plus size={15} /> {t('settings.add')}
            </button>
          </div>
          {list.length === 0 ? (
            <p className="py-4 text-center text-xs text-neutral-400">{t('settings.sectorsEmpty')}</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {list.map((s) => (
                <span key={s} className="ios26-chip inline-flex items-center gap-1.5 rounded-[11px] px-2.5 py-1.5 text-[13px] font-semibold text-[var(--ios26-text)]">
                  {s}
                  <button onClick={() => remove(s)} title={t('settings.delete')} className="text-neutral-400 hover:text-red-500"><X size={13} /></button>
                </span>
              ))}
            </div>
          )}
        </div>
      )}
    </Card>
  );
}

/** 投资偏好：纯 markdown，手动编辑；分析时注入各专家上下文 */
function PrefsSection() {
  const t = useT();
  const [md, setMd] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    client.getInvestmentPrefs().then((v) => { setMd(v); setLoading(false); }).catch(() => setLoading(false));
  }, []);

  const save = async () => {
    setSaving(true);
    setSaved(false);
    try {
      const v = await client.updateInvestmentPrefs(md);
      setMd(v);
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card title={t('settings.tabPrefs')} desc={t('settings.prefsDesc')}>
      {loading ? (
        <div className="flex items-center gap-2 py-10 text-sm text-neutral-400"><Loader2 size={16} className="animate-spin" /> {t('common.loading')}</div>
      ) : (
        <div className="space-y-3">
          <textarea
            value={md}
            onChange={(e) => setMd(e.target.value)}
            spellCheck={false}
            rows={22}
            placeholder={t('settings.prefsPlaceholder')}
            className="ios26-command w-full resize-y rounded-[14px] px-4 py-3 font-mono text-[13px] leading-relaxed text-[var(--ios26-text)] outline-none placeholder:text-neutral-400"
          />
          <div className="flex items-center gap-3">
            <button
              onClick={() => void save()}
              disabled={saving}
              className="ios26-primary flex items-center gap-1.5 rounded-[12px] px-4 py-2 text-sm font-bold disabled:opacity-50"
            >
              {saving ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />}
              {t('common.save')}
            </button>
            {saved && <span className="text-xs font-semibold text-emerald-600">{t('settings.saved')}</span>}
            <span className="text-xs text-neutral-400">{t('settings.prefsClearHint')}</span>
          </div>
        </div>
      )}
    </Card>
  );
}

const inputCls =
  'ios26-input w-full rounded-[14px] px-3 py-2.5 text-sm font-medium text-neutral-900 outline-none';

function SaveButton({ saved, onClick }: { saved: boolean; onClick: () => void }) {
  const t = useT();
  return (
    <button
      onClick={onClick}
      className="ios26-primary flex items-center gap-1.5 rounded-[14px] px-4 py-2.5 text-sm font-bold"
    >
      {saved ? (
        <>
          <Check size={15} /> {t('settings.saved')}
        </>
      ) : (
        t('settings.saveChanges')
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
  const t = useT();
  const user = useAppStore((s) => s.user);
  const setUser = useAppStore((s) => s.setUser);
  const [name, setName] = useState(user?.name ?? '');
  const [orgName, setOrgName] = useState('');
  const [avatar, setAvatar] = useState(user?.avatar ?? '');
  const [role, setRole] = useState(user?.role ?? '');
  const [saved, setSaved] = useState(false);
  const [pwOpen, setPwOpen] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let alive = true;
    client.getProfile().then((p) => {
      if (!alive) return;
      setName(p.name);
      setOrgName(p.orgName);
      setAvatar(p.avatar);
      setRole(p.role ? (ROLE_LABEL[p.role] ? t(ROLE_LABEL[p.role]) : p.role) : '');
    }).catch(() => {});
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pickAvatar = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (fileRef.current) fileRef.current.value = '';
    if (!f) return;
    try {
      setAvatar(await fileToAvatarDataUrl(f));
    } catch {
      alert(t('settings.avatarError'));
    }
  };

  const save = async () => {
    const updated = await client.updateProfile({ name, orgName, avatar, role });
    setUser(updated);
    setSaved(true);
    setTimeout(() => setSaved(false), 1500);
  };

  return (
    <>
      <Card title={t('settings.tabProfile')} desc={t('settings.profileDesc')}>
        <div className="flex items-center gap-4">
          <div className="relative">
            <img
              src={userAvatar(avatar)}
              className="h-16 w-16 rounded-[18px] border border-black/10 bg-white object-cover"
            />
            <button
              onClick={() => fileRef.current?.click()}
              title={t('settings.uploadAvatar')}
              className="absolute -bottom-1 -right-1 flex h-6 w-6 items-center justify-center rounded-full bg-black text-white shadow dark:bg-white dark:text-black"
            >
              <Camera size={12} />
            </button>
            <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={pickAvatar} />
          </div>
          <button onClick={() => fileRef.current?.click()} className="ios26-chip rounded-[12px] px-3 py-2 text-xs font-bold hover:bg-black/5">
            {t('settings.changeAvatar')}
          </button>
        </div>
        <div className="mt-5 grid grid-cols-2 gap-4">
          <Field label={t('settings.displayName')}>
            <input value={name} onChange={(e) => setName(e.target.value)} className={inputCls} />
          </Field>
          <Field label={t('settings.email')}>
            <input value={user?.email ?? ''} disabled className={`${inputCls} text-neutral-400`} />
          </Field>
          <Field label={t('settings.roleTitle')}>
            <input value={role} onChange={(e) => setRole(e.target.value)} placeholder={t('settings.rolePlaceholder')} className={inputCls} />
          </Field>
          <Field label={t('settings.organization')}>
            <input value={orgName} onChange={(e) => setOrgName(e.target.value)} placeholder={t('settings.orgPlaceholder')} className={inputCls} />
          </Field>
        </div>
        <div className="mt-5 flex items-center gap-3">
          <SaveButton saved={saved} onClick={save} />
          <button
            onClick={() => setPwOpen(true)}
            className="ios26-chip flex items-center gap-1.5 rounded-[14px] px-4 py-2.5 text-sm font-bold hover:bg-black/5"
          >
            <KeyRound size={15} /> {t('settings.changePassword')}
          </button>
        </div>
        <div className="mt-3">
          <button
            type="button"
            onClick={() => setPrivacyOpen(true)}
            className="text-xs font-semibold text-neutral-500 underline decoration-neutral-300 underline-offset-2 transition-colors hover:text-black"
          >
            {t('settings.privacyLink')}
          </button>
        </div>
      </Card>
      {pwOpen && <PasswordModal onClose={() => setPwOpen(false)} />}
      {privacyOpen && <PrivacyModal onClose={() => setPrivacyOpen(false)} />}
    </>
  );
}

function PasswordModal({ onClose }: { onClose: () => void }) {
  const t = useT();
  const [oldPw, setOldPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async () => {
    setError('');
    if (newPw.length < 4) return setError(t('settings.pwTooShort'));
    if (newPw !== confirm) return setError(t('settings.pwMismatch'));
    setBusy(true);
    try {
      await client.changePassword(oldPw, newPw);
      onClose();
    } catch {
      setError(t('settings.pwChangeFailed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-white/20 p-4 backdrop-blur-xl">
      <div className="ios26-card w-full max-w-sm rounded-[22px] p-6">
        <h2 className="text-base font-black text-black">{t('settings.changePassword')}</h2>
        <div className="mt-4 space-y-3">
          <Field label={t('settings.currentPassword')}>
            <input type="password" value={oldPw} onChange={(e) => setOldPw(e.target.value)} className={inputCls} />
          </Field>
          <Field label={t('settings.newPassword')}>
            <input type="password" value={newPw} onChange={(e) => setNewPw(e.target.value)} className={inputCls} />
          </Field>
          <Field label={t('settings.confirmPassword')}>
            <input type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} className={inputCls} />
          </Field>
        </div>
        {error && <p className="mt-3 text-xs text-red-600">{error}</p>}
        <div className="mt-5 flex gap-3">
          <button onClick={onClose} className="flex-1 rounded-[14px] bg-neutral-100 py-2.5 text-sm font-bold text-neutral-700 hover:bg-neutral-200">{t('common.cancel')}</button>
          <button onClick={submit} disabled={busy || !oldPw || !newPw} className="ios26-primary flex-1 rounded-[14px] py-2.5 text-sm font-bold disabled:opacity-50">
            {busy ? t('settings.submitting') : t('settings.confirmChange')}
          </button>
        </div>
      </div>
    </div>
  );
}

function CreditsSection() {
  const t = useT();
  const [data, setData] = useState<CreditsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [qrOpen, setQrOpen] = useState(false);

  useEffect(() => {
    let alive = true;
    client.getCredits().then((d) => alive && setData(d)).catch(() => {}).finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, []);

  const fmtTime = (iso: string) => new Date(iso).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  const reasonLabel = (r: string) => (r.startsWith('report') ? `${t('settings.reasonReport')}${r.includes(':') ? ` · ${r.split(':').slice(1).join(':')}` : ''}` : r === 'grant' ? t('settings.reasonGrant') : r);
  const low = (data?.balance ?? 0) < 5;

  return (
    <>
    <Card title={t('settings.tabCredits')} desc={t('settings.creditsDesc')}>
      {loading ? (
        <div className="flex h-24 items-center justify-center text-neutral-400"><Loader2 className="animate-spin" /></div>
      ) : (
        <>
          <div className="ios26-card-subtle flex items-end justify-between rounded-[16px] p-5">
            <div>
              <p className="text-xs font-semibold text-neutral-400">{t('settings.currentBalance')}</p>
              <p className={`mt-1 text-4xl font-black ${low ? 'text-red-500' : 'text-black'}`}>{data?.balance ?? 0}</p>
              <p className="mt-0.5 text-xs text-neutral-400">{t('settings.creditsReportsLeft', { n: Math.max(0, Math.floor((data?.balance ?? 0) / 5)) })}</p>
            </div>
            <div className="text-right">
              {low && <p className="mb-1 text-xs font-bold text-red-500">{t('settings.lowBalance')}</p>}
              <button
                type="button"
                onClick={() => setQrOpen(true)}
                className="ios26-chip rounded-[10px] px-3 py-1.5 text-xs font-bold text-neutral-600 transition-colors hover:bg-black/5 hover:text-black"
              >
                {t('settings.topUp')}
              </button>
            </div>
          </div>

          <p className="mb-2 mt-6 text-xs font-bold text-neutral-500">{t('settings.usageHistory')}</p>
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
                    <span className="w-14 text-right text-xs text-neutral-400">{t('settings.balanceAfter', { n: l.balanceAfter })}</span>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="ios26-card-subtle rounded-[14px] border-dashed py-8 text-center text-xs text-neutral-400">{t('settings.noUsage')}</div>
          )}
        </>
      )}
    </Card>

    {qrOpen && (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-sm"
        onClick={() => setQrOpen(false)}
      >
        <div className="ios26-card relative w-full max-w-xs rounded-[24px] p-6" onClick={(e) => e.stopPropagation()}>
          <button
            onClick={() => setQrOpen(false)}
            className="absolute right-3 top-3 rounded-full p-1 text-neutral-400 transition-colors hover:bg-black/5 hover:text-black"
          >
            <X size={18} />
          </button>
          <h3 className="text-center text-base font-black text-black">{t('settings.topUp')}</h3>
          <p className="mt-1 text-center text-xs text-neutral-400">{t('settings.qrHint')}</p>
          <img src="/contact-qr.png" alt={t('settings.qrAlt')} className="mx-auto mt-4 w-full max-w-[240px] rounded-[16px]" />
        </div>
      </div>
    )}
    </>
  );
}

// 端侧本地模型（预览配置，暂不生效；端侧版本上线后启用）
// name 为模型名（不译），suffix 存中文后缀的 i18n key（渲染处 t() 拼接）
const LOCAL_MODELS: { id: string; name: string; suffix?: string; size: string }[] = [
  { id: 'qwen3-8b-ondevice', name: 'Qwen3-8B', suffix: 'settings.modelOndevice', size: '4.7 GB' },
  { id: 'qwen3-4b-ondevice', name: 'Qwen3-4B', suffix: 'settings.modelLite', size: '2.5 GB' },
  { id: 'llama3.2-3b', name: 'Llama-3.2-3B', size: '2.0 GB' },
  { id: 'phi-3.5-mini', name: 'Phi-3.5-mini', size: '2.2 GB' },
];
const QUANTS = ['Q4_K_M', 'Q5_K_M', 'Q8_0', 'FP16'];
// label 存 i18n key，渲染处用 t(label)
const DEVICES: { id: string; label: string }[] = [
  { id: 'auto', label: 'settings.deviceAuto' },
  { id: 'gpu', label: 'settings.deviceGpu' },
  { id: 'cpu', label: 'settings.deviceCpu' },
];

function ModelSection() {
  const t = useT();
  // 以下均为端侧版本的预览配置：可在界面上切换以感受体验，但不会保存、不会生效。
  const [localModel, setLocalModel] = useState('qwen3-8b-ondevice');
  const [quant, setQuant] = useState('Q4_K_M');
  const [device, setDevice] = useState('auto');
  const [ctxLen, setCtxLen] = useState('8192');
  const [gpuAccel, setGpuAccel] = useState(true);

  return (
    <>
    <Card
      title={t('settings.modelCardTitle')}
      desc={t('settings.modelCardDesc')}
    >
      <div className="mb-4 flex items-center gap-2 rounded-[14px] border border-black/[0.06] bg-black/[0.03] px-3 py-2 text-xs font-semibold text-neutral-500">
        <Sparkles size={13} /> {t('settings.modelPreviewNote')}
      </div>

      <div className="grid gap-4">
        <Field label={t('settings.localModel')}>
          <div className="grid gap-2 sm:grid-cols-2">
            {LOCAL_MODELS.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setLocalModel(m.id)}
                className={`ios26-input flex items-center justify-between rounded-[14px] px-3 py-2.5 text-sm ${
                  localModel === m.id ? 'border-black/20 bg-black/[0.04] font-bold' : 'text-neutral-500'
                }`}
              >
                <span className="flex items-center gap-2">
                  <Cpu size={14} className="flex-shrink-0 text-neutral-400" />
                  {m.name}{m.suffix ? ` · ${t(m.suffix)}` : ''}
                </span>
                <span className="text-xs font-normal text-neutral-400">{m.size}</span>
              </button>
            ))}
          </div>
        </Field>

        <Field label={t('settings.quant')}>
          <div className="grid grid-cols-4 gap-2">
            {QUANTS.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => setQuant(q)}
                className={`ios26-input rounded-[14px] px-2 py-2 text-sm ${
                  quant === q ? 'border-black/20 bg-black/[0.04] font-bold' : 'text-neutral-500'
                }`}
              >
                {q}
              </button>
            ))}
          </div>
        </Field>

        <Field label={t('settings.runDevice')}>
          <div className="grid grid-cols-3 gap-2">
            {DEVICES.map((d) => (
              <button
                key={d.id}
                type="button"
                onClick={() => setDevice(d.id)}
                className={`ios26-input rounded-[14px] px-3 py-2 text-sm ${
                  device === d.id ? 'border-black/20 bg-black/[0.04] font-bold' : 'text-neutral-500'
                }`}
              >
                {t(d.label)}
              </button>
            ))}
          </div>
        </Field>

        <Field label={t('settings.contextLength')}>
          <select value={ctxLen} onChange={(e) => setCtxLen(e.target.value)} className={inputCls}>
            <option value="4096">{t('settings.ctx4k')}</option>
            <option value="8192">{t('settings.ctx8k')}</option>
            <option value="16384">{t('settings.ctx16k')}</option>
            <option value="32768">{t('settings.ctx32k')}</option>
          </select>
        </Field>

        <div className="flex items-center justify-between rounded-[14px] border border-black/[0.06] bg-black/[0.02] px-3.5 py-3">
          <div>
            <div className="text-sm font-bold text-black">{t('settings.gpuAccel')}</div>
            <div className="mt-0.5 text-xs text-neutral-400">{t('settings.gpuAccelDesc')}</div>
          </div>
          <button
            type="button"
            onClick={() => setGpuAccel((v) => !v)}
            className={`relative h-6 w-11 flex-shrink-0 rounded-full transition-colors ${gpuAccel ? 'bg-black' : 'bg-black/15'}`}
          >
            <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition-all ${gpuAccel ? 'left-[22px]' : 'left-0.5'}`} />
          </button>
        </div>
      </div>

      <div className="mt-4 flex items-center gap-3">
        <button
          type="button"
          disabled
          className="ios26-input cursor-not-allowed rounded-[14px] px-4 py-2.5 text-sm font-bold text-neutral-400"
        >
          {t('settings.effectiveAfterLaunch')}
        </button>
      </div>
    </Card>

    {/* 端侧版本规划（预告，功能暂未开放） */}
    <div className="ios26-card relative mb-5 overflow-hidden rounded-[22px] p-6">
      <div className="mb-2 flex items-center gap-2">
        <div className="flex h-9 w-9 items-center justify-center rounded-[12px] bg-black/[0.05]">
          <Cpu size={18} className="text-black" />
        </div>
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-base font-black text-black">{t('settings.onDeviceTitle')}</h2>
            <span className="inline-flex items-center gap-1 rounded-full bg-black/[0.06] px-2 py-0.5 text-[11px] font-bold text-neutral-500">
              <Sparkles size={11} /> {t('settings.comingSoon')}
            </span>
          </div>
          <p className="mt-0.5 text-xs text-neutral-400">{t('settings.onDeviceDesc')}</p>
        </div>
      </div>

      <div className="mt-3 grid gap-2.5 sm:grid-cols-3">
        <div className="rounded-[14px] border border-black/[0.06] bg-black/[0.02] p-3">
          <Lock size={15} className="text-neutral-500" />
          <div className="mt-1.5 text-sm font-bold text-black">{t('settings.dataNeverLeaves')}</div>
          <div className="mt-0.5 text-xs text-neutral-400">{t('settings.dataNeverLeavesDesc')}</div>
        </div>
        <div className="rounded-[14px] border border-black/[0.06] bg-black/[0.02] p-3">
          <WifiOff size={15} className="text-neutral-500" />
          <div className="mt-1.5 text-sm font-bold text-black">{t('settings.worksOffline')}</div>
          <div className="mt-0.5 text-xs text-neutral-400">{t('settings.worksOfflineDesc')}</div>
        </div>
        <div className="rounded-[14px] border border-black/[0.06] bg-black/[0.02] p-3">
          <ServerCog size={15} className="text-neutral-500" />
          <div className="mt-1.5 text-sm font-bold text-black">{t('settings.privateDeployment')}</div>
          <div className="mt-0.5 text-xs text-neutral-400">{t('settings.privateDeploymentDesc')}</div>
        </div>
      </div>

      <button
        type="button"
        disabled
        className="ios26-input mt-4 cursor-not-allowed rounded-[14px] px-4 py-2.5 text-sm font-bold text-neutral-400"
      >
        {t('settings.stayTuned')}
      </button>
    </div>
    </>
  );
}
