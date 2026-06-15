import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { X, UploadCloud, Loader2, Sparkles } from 'lucide-react';
import { useProjectsStore } from '@/store/projectsStore';
import { client } from '@/services';

const INDUSTRIES = ['AI & 机器人', '生物医药', '新能源', 'FinTech & Web3', '医疗器械', '商业航天', '低空经济', '半导体'];
const ROUNDS = ['天使轮', 'Pre-A', 'A 轮', 'B 轮', 'C 轮'];

export function NewProjectModal({ onClose }: { onClose: () => void }) {
  const create = useProjectsStore((s) => s.create);
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [industry, setIndustry] = useState(INDUSTRIES[0]);
  const [round, setRound] = useState(ROUNDS[2]);
  const [description, setDescription] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [creating, setCreating] = useState(false);

  const handleCreate = async () => {
    if (!name.trim()) return;
    setCreating(true);
    const p = await create({ name, industry, financingRound: round, description });
    if (file) {
      await client.uploadSource(p.id, file);
    }
    setCreating(false);
    navigate(`/projects/${p.id}`);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-white/20 p-4 backdrop-blur-xl">
      <div className="ios26-card w-full max-w-lg rounded-[24px] p-6">
        <div className="mb-5 flex items-center justify-between">
          <h2 className="text-lg font-black text-black">新建项目</h2>
          <button onClick={onClose} className="ios26-icon-button rounded-[11px] p-1.5">
            <X size={20} />
          </button>
        </div>

        <div className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-neutral-500">项目名称</label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoFocus
              placeholder="如：星河机器人"
              className="ios26-input w-full rounded-[14px] px-3 py-2.5 text-sm font-medium text-neutral-900 outline-none placeholder:text-neutral-400"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-neutral-500">所属赛道</label>
              <select
                value={industry}
                onChange={(e) => setIndustry(e.target.value)}
                className="ios26-input w-full rounded-[14px] px-3 py-2.5 text-sm font-medium text-neutral-900 outline-none"
              >
                {INDUSTRIES.map((i) => (
                  <option key={i}>{i}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-neutral-500">融资轮次</label>
              <select
                value={round}
                onChange={(e) => setRound(e.target.value)}
                className="ios26-input w-full rounded-[14px] px-3 py-2.5 text-sm font-medium text-neutral-900 outline-none"
              >
                {ROUNDS.map((r) => (
                  <option key={r}>{r}</option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-neutral-500">项目简介（可选）</label>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={2}
              placeholder="一句话描述这个项目做什么"
              className="ios26-input w-full resize-none rounded-[14px] px-3 py-2.5 text-sm font-medium text-neutral-900 outline-none placeholder:text-neutral-400"
            />
          </div>

          <label className="ios26-card-subtle flex cursor-pointer flex-col items-center justify-center rounded-[18px] border-dashed py-6 transition-colors hover:border-black/20">
            <input
              type="file"
              className="hidden"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            />
            <UploadCloud size={22} className="mb-2 text-neutral-400" />
            <span className="text-sm font-medium text-neutral-700">
              {file?.name ?? '点击上传 BP 文件'}
            </span>
            <span className="mt-0.5 text-xs text-neutral-400">PDF / Word / PPT</span>
          </label>
        </div>

        <div className="mt-6 flex gap-3">
          <button
            onClick={onClose}
            className="flex-1 rounded-[14px] bg-neutral-100 py-2.5 text-sm font-bold text-neutral-700 hover:bg-neutral-200"
          >
            取消
          </button>
          <button
            onClick={handleCreate}
            disabled={!name.trim() || creating}
            className="ios26-primary flex flex-1 items-center justify-center gap-2 rounded-[14px] py-2.5 text-sm font-bold disabled:opacity-50"
          >
            {creating ? (
              <Loader2 size={16} className="animate-spin" />
            ) : (
              <>
                <Sparkles size={15} /> 创建并进入工作台
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
