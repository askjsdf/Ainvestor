import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Mail, Lock, Loader2, ArrowRight, UserRound, Ticket, X } from 'lucide-react';
import { useAppStore } from '@/store/appStore';
import { Markdown } from '@/components/Markdown';
import { PRIVACY_POLICY_MD } from '@/content/privacyPolicy';

function BrandMark({ className = 'h-9 w-9' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg">
      <path d="M50 5L90 27.5V72.5L50 95L10 72.5V27.5L50 5Z" stroke="#D4AF37" strokeWidth="8" strokeLinejoin="round" fill="none" />
      <path d="M50 15L82 33V67L50 85L18 67V33L50 15Z" stroke="currentColor" strokeWidth="6" strokeLinejoin="round" fill="none" />
      <path d="M30 70L50 30L70 70" stroke="currentColor" strokeWidth="8" strokeLinecap="round" />
    </svg>
  );
}

export function LoginPage() {
  const login = useAppStore((s) => s.login);
  const register = useAppStore((s) => s.register);
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [privacyAgreed, setPrivacyAgreed] = useState(true); // 默认勾选
  const [showPrivacy, setShowPrivacy] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (mode === 'register' && !privacyAgreed) {
      setError('请阅读并同意《隐私协议》后再注册。');
      return;
    }
    setLoading(true);
    setError('');
    try {
      if (mode === 'register') {
        await register({ name, email, password, inviteCode: inviteCode.trim() });
      } else {
        await login({ email, password });
      }
      navigate('/projects');
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (mode === 'register' && msg.includes('403')) {
        setError('邀请码无效或已被使用。');
      } else {
        setError(mode === 'login' ? '邮箱或密码不正确。' : '注册失败，请检查邀请码或换一个邮箱。');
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
            你的 AI 投资团队，
            <br />
            已在办公室就位。
          </h1>
          <p className="mt-5 text-base leading-relaxed text-neutral-500">
            11 位 AI 专家从初筛、尽调到投委会决策，全流程协作分析每一个创业项目。上传 BP，看团队为你工作。
          </p>
        </div>

        <div className="flex gap-4 text-sm text-neutral-500">
          <div className="ios26-card rounded-[18px] px-4 py-3">
            <div className="text-2xl font-black text-black">11</div>
            <div>角色化 Agent</div>
          </div>
          <div className="ios26-card rounded-[18px] px-4 py-3">
            <div className="text-2xl font-black text-black">6</div>
            <div>阶段分析流程</div>
          </div>
          <div className="ios26-card rounded-[18px] px-4 py-3">
            <div className="text-2xl font-black text-black">∞</div>
            <div>并行项目分析</div>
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
            {mode === 'login' ? '登录工作站' : '创建账户'}
          </h2>
          <p className="mt-1.5 text-sm text-neutral-500">
            {mode === 'login' ? '欢迎回来，继续你的投资分析。' : '加入你的投资机构。'}
          </p>

          <form onSubmit={handleSubmit} className="mt-8 space-y-4">
            {mode === 'register' && (
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-neutral-500">显示名称</label>
                <div className="ios26-input flex items-center rounded-[14px] px-3">
                  <UserRound size={16} className="text-neutral-400" />
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full bg-transparent px-2.5 py-3 text-sm font-medium text-neutral-900 outline-none"
                    placeholder="你的名字"
                    autoComplete="name"
                    required
                  />
                </div>
              </div>
            )}

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-neutral-500">工作邮箱</label>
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
              <label className="mb-1.5 block text-xs font-semibold text-neutral-500">密码</label>
              <div className="ios26-input flex items-center rounded-[14px] px-3">
                <Lock size={16} className="text-neutral-400" />
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full bg-transparent px-2.5 py-3 text-sm font-medium text-neutral-900 outline-none"
                  placeholder="请输入密码"
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  required
                />
              </div>
            </div>

            {mode === 'register' && (
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-neutral-500">内测邀请码</label>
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
                  我已阅读并同意
                  <button
                    type="button"
                    onClick={() => setShowPrivacy(true)}
                    className="font-semibold text-black hover:underline"
                  >
                    《隐私协议》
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
                  {mode === 'login' ? '登录' : '注册并进入'}
                  <ArrowRight size={16} strokeWidth={2.5} />
                </>
              )}
            </button>
          </form>

          <p className="mt-6 text-center text-sm text-neutral-500">
            {mode === 'login' ? '还没有账户？' : '已有账户？'}
            <button
              onClick={() => {
                setError('');
                setMode(mode === 'login' ? 'register' : 'login');
              }}
              className="ml-1.5 font-semibold text-black hover:underline"
            >
              {mode === 'login' ? '注册' : '去登录'}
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
            <h3 className="text-lg font-black text-black">隐私协议</h3>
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
