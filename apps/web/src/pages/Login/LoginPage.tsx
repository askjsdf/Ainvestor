import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Mail, Lock, Loader2, ArrowRight, UserRound, Ticket, X } from 'lucide-react';
import { useAppStore } from '@/store/appStore';
import { Markdown } from '@/components/Markdown';
import { PRIVACY_POLICY_MD } from '@/content/privacyPolicy';
import { useT } from '@/i18n';

function BrandMark({ className = 'h-9 w-9' }: { className?: string }) {
  return (
    <>
      <img src="/logo-light.svg" alt="AInvestor" className={`${className} object-contain dark:hidden`} />
      <img src="/logo-dark.svg" alt="" aria-hidden className={`${className} hidden object-contain dark:block`} />
    </>
  );
}

export function LoginPage() {
  const t = useT();
  const login = useAppStore((s) => s.login);
  const register = useAppStore((s) => s.register);
  const navigate = useNavigate();
  const [sp] = useSearchParams();
  const from = sp.get('from');
  const sessionExpired = sp.get('expired') === '1';
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [remember, setRemember] = useState(true); // 记住我，默认勾选
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [privacyAgreed, setPrivacyAgreed] = useState(true); // 默认勾选
  const [showPrivacy, setShowPrivacy] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (mode === 'register' && !privacyAgreed) {
      setError(t('login.errAgree'));
      return;
    }
    setLoading(true);
    setError('');
    try {
      if (mode === 'register') {
        await register({ name, email, password, inviteCode: inviteCode.trim() });
      } else {
        await login({ email, password, remember });
      }
      // 会话过期跳登录时带了原页面 → 登录后跳回；否则回项目工作台
      navigate(from && !from.startsWith('/login') ? from : '/projects');
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (mode === 'register' && msg.includes('403')) {
        setError(t('login.errInvite'));
      } else {
        setError(mode === 'login' ? t('login.errLogin') : t('login.errRegister'));
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
    <div className="ios26-shell flex h-full w-full">
      <div className="relative hidden flex-1 flex-col justify-between overflow-hidden p-12 text-black lg:flex">
        <div className="flex items-center gap-3">
          <BrandMark className="h-10 w-10" />
          <span className="text-2xl font-black tracking-normal">AInvestor</span>
        </div>

        <div className="ios26-card max-w-md rounded-[24px] p-8">
          <h1 className="text-4xl font-black leading-tight">
            {t('login.heroTitleA')}
            <br />
            {t('login.heroTitleB')}
          </h1>
          <p className="mt-5 text-base leading-relaxed text-neutral-500">
            {t('login.heroDesc')}
          </p>
        </div>

        <div className="flex gap-4 text-sm text-neutral-500">
          <div className="ios26-card rounded-[18px] px-4 py-3">
            <div className="text-2xl font-black text-black">11</div>
            <div>{t('login.statAgents')}</div>
          </div>
          <div className="ios26-card rounded-[18px] px-4 py-3">
            <div className="text-2xl font-black text-black">6</div>
            <div>{t('login.statStages')}</div>
          </div>
          <div className="ios26-card rounded-[18px] px-4 py-3">
            <div className="text-2xl font-black text-black">∞</div>
            <div>{t('login.statParallel')}</div>
          </div>
        </div>
      </div>

      <div className="flex flex-1 items-center justify-center p-8">
        <div className="ios26-card w-full max-w-sm rounded-[24px] p-7">
          <div className="mb-8 lg:hidden">
            <div className="flex items-center gap-2.5">
              <BrandMark className="h-9 w-9" />
              <span className="text-lg font-black">AInvestor</span>
            </div>
          </div>

          <h2 className="text-2xl font-black text-black">
            {mode === 'login' ? t('login.titleLogin') : t('login.titleRegister')}
          </h2>
          <p className="mt-1.5 text-sm text-neutral-500">
            {mode === 'login' ? t('login.subLogin') : t('login.subRegister')}
          </p>

          <form onSubmit={handleSubmit} className="mt-8 space-y-4">
            {sessionExpired && mode === 'login' && (
              <div className="rounded-[14px] border border-amber-200 bg-amber-50 px-3 py-2 text-sm font-medium text-amber-700">
                {t('login.sessionExpired')}
              </div>
            )}
            {mode === 'register' && (
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-neutral-500">{t('login.displayName')}</label>
                <div className="ios26-input flex items-center rounded-[14px] px-3">
                  <UserRound size={16} className="text-neutral-400" />
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full bg-transparent px-2.5 py-3 text-sm font-medium text-neutral-900 outline-none"
                    placeholder={t('login.namePlaceholder')}
                    autoComplete="name"
                    required
                  />
                </div>
              </div>
            )}

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-neutral-500">{t('login.workEmail')}</label>
              <div className="ios26-input flex items-center rounded-[14px] px-3">
                <Mail size={16} className="text-neutral-400" />
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full bg-transparent px-2.5 py-3 text-sm font-medium text-neutral-900 outline-none"
                  placeholder="you@example.com"
                  autoComplete="email"
                  required
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-neutral-500">{t('login.passwordLabel')}</label>
              <div className="ios26-input flex items-center rounded-[14px] px-3">
                <Lock size={16} className="text-neutral-400" />
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full bg-transparent px-2.5 py-3 text-sm font-medium text-neutral-900 outline-none"
                  placeholder={t('login.passwordPlaceholder')}
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  required
                />
              </div>
            </div>

            {mode === 'login' && (
              <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-neutral-500 select-none">
                <input
                  type="checkbox"
                  checked={remember}
                  onChange={(e) => setRemember(e.target.checked)}
                  className="h-3.5 w-3.5 flex-shrink-0 accent-black"
                />
                <span>{t('login.remember')}</span>
              </label>
            )}

            {mode === 'register' && (
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-neutral-500">{t('login.inviteCode')}</label>
                <div className="ios26-input flex items-center rounded-[14px] px-3">
                  <Ticket size={16} className="text-neutral-400" />
                  <input
                    type="text"
                    value={inviteCode}
                    onChange={(e) => setInviteCode(e.target.value)}
                    className="w-full bg-transparent px-2.5 py-3 text-sm font-medium uppercase tracking-wider text-neutral-900 outline-none"
                    placeholder="AINV-XXXX-XXXX"
                    autoComplete="off"
                    required
                  />
                </div>
              </div>
            )}

            {mode === 'register' && (
              <label className="flex items-start gap-2 text-xs leading-relaxed text-neutral-500">
                <input
                  type="checkbox"
                  checked={privacyAgreed}
                  onChange={(e) => setPrivacyAgreed(e.target.checked)}
                  className="mt-0.5 h-3.5 w-3.5 flex-shrink-0 accent-black"
                />
                <span>
                  {t('login.agreePrefix')}
                  <button
                    type="button"
                    onClick={() => setShowPrivacy(true)}
                    className="font-semibold text-black hover:underline"
                  >
                    {t('login.privacy')}
                  </button>
                </span>
              </label>
            )}

            {error && (
              <div className="rounded-[14px] border border-rose-100 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-600">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="ios26-primary flex w-full items-center justify-center gap-2 rounded-[14px] py-3 text-sm font-bold transition-all disabled:opacity-60"
            >
              {loading ? (
                <Loader2 size={18} className="animate-spin" />
              ) : (
                <>
                  {mode === 'login' ? t('login.submitLogin') : t('login.submitRegister')}
                  <ArrowRight size={16} strokeWidth={2.5} />
                </>
              )}
            </button>
          </form>

          <p className="mt-6 text-center text-sm text-neutral-500">
            {mode === 'login' ? t('login.noAccount') : t('login.haveAccount')}
            <button
              onClick={() => {
                setError('');
                setMode(mode === 'login' ? 'register' : 'login');
              }}
              className="ml-1.5 font-semibold text-black hover:underline"
            >
              {mode === 'login' ? t('login.goRegister') : t('login.goLogin')}
            </button>
          </p>
        </div>
      </div>
    </div>

    {showPrivacy && (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-sm"
        onClick={() => setShowPrivacy(false)}
      >
        <div
          className="ios26-card relative flex max-h-[82vh] w-full max-w-2xl flex-col rounded-[24px]"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between border-b border-black/5 px-6 py-4">
            <h3 className="text-lg font-black text-black">{t('login.privacyTitle')}</h3>
            <button
              onClick={() => setShowPrivacy(false)}
              className="rounded-full p-1 text-neutral-400 transition-colors hover:bg-black/5 hover:text-black"
            >
              <X size={18} />
            </button>
          </div>
          <div className="overflow-y-auto custom-scrollbar px-6 py-4">
            <Markdown content={PRIVACY_POLICY_MD} />
          </div>
        </div>
      </div>
    )}
    </>
  );
}
