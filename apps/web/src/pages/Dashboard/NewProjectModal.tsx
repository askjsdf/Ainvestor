import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { X, UploadCloud, Loader2, Sparkles, FileText } from 'lucide-react';
import { useProjectsStore } from '@/store/projectsStore';
import { client } from '@/services';
import { ACCEPT_EXT, filterAccepted } from '@/lib/upload';
import { useT } from '@/i18n';

export function NewProjectModal({ onClose }: { onClose: () => void }) {
  const t = useT();
  const create = useProjectsStore((s) => s.create);
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [industry, setIndustry] = useState('');
  const [round, setRound] = useState('');
  const [description, setDescription] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [dragOver, setDragOver] = useState(false);
  const [creating, setCreating] = useState(false);
  const [sectors, setSectors] = useState<string[]>([]);
  const [sectorOpen, setSectorOpen] = useState(false);

  useEffect(() => {
    client.getSectors().then(setSectors).catch(() => {});
  }, []);

  const sectorSuggestions = useMemo(() => {
    const q = industry.trim().toLowerCase();
    return sectors.filter((s) => s.toLowerCase() !== q && (!q || s.toLowerCase().includes(q))).slice(0, 8);
  }, [sectors, industry]);

  /** 追加文件：过滤支持的格式 + 去重（按名称+大小） */
  const addFiles = (incoming: File[]) => {
    const { ok, skipped } = filterAccepted(incoming);
    if (skipped) alert(t('newproject.skipped', { n: skipped, ext: ACCEPT_EXT }));
    if (!ok.length) return;
    setFiles((prev) => {
      const seen = new Set(prev.map((f) => `${f.name}_${f.size}`));
      return [...prev, ...ok.filter((f) => !seen.has(`${f.name}_${f.size}`))];
    });
  };

  const handleCreate = async () => {
    if (!name.trim() || creating) return;
    setCreating(true);
    try {
      const p = await create({
        name: name.trim(),
        industry: industry.trim(),
        financingRound: round.trim(),
        description: description.trim(),
      });
      // 逐个上传（单个失败不阻断建项目）
      const failed: string[] = [];
      for (const f of files) {
        try {
          await client.uploadSource(p.id, f);
        } catch {
          failed.push(f.name);
        }
      }
      if (failed.length) alert(t('newproject.uploadFailed', { files: failed.join('、') }));
      onClose(); // 关闭弹窗状态，避免返回列表页时又弹出新建框
      navigate(`/projects/${p.id}`);
    } catch {
      setCreating(false);
      alert(t('newproject.createFailed'));
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-white/20 p-4 backdrop-blur-xl">
      <div className="ios26-card flex max-h-[90vh] w-full max-w-lg flex-col rounded-[24px]">
        <div className="flex flex-shrink-0 items-center justify-between p-6 pb-3">
          <h2 className="text-lg font-black text-black">{t('newproject.title')}</h2>
          <button onClick={onClose} className="ios26-icon-button rounded-[11px] p-1.5">
            <X size={20} />
          </button>
        </div>

        <div className="custom-scrollbar flex-1 overflow-y-auto px-6">
          <div className="space-y-4 pb-1">
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-neutral-500">{t('newproject.name')}</label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoFocus
              placeholder={t('newproject.namePlaceholder')}
              className="ios26-input w-full rounded-[14px] px-3 py-2.5 text-sm font-medium text-neutral-900 outline-none placeholder:text-neutral-400"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="relative">
              <label className="mb-1.5 block text-xs font-semibold text-neutral-500">{t('newproject.sector')}</label>
              <input
                value={industry}
                onChange={(e) => { setIndustry(e.target.value); setSectorOpen(true); }}
                onFocus={() => setSectorOpen(true)}
                onBlur={() => setTimeout(() => setSectorOpen(false), 120)}
                placeholder={t('newproject.sectorPlaceholder')}
                className="ios26-input w-full rounded-[14px] px-3 py-2.5 text-sm font-medium text-neutral-900 outline-none placeholder:text-neutral-400"
              />
              {sectorOpen && sectorSuggestions.length > 0 && (
                <div className="ios26-menu absolute left-0 right-0 top-full z-50 mt-1 max-h-48 overflow-y-auto custom-scrollbar rounded-[12px] py-1">
                  {sectorSuggestions.map((s) => (
                    <button
                      key={s}
                      type="button"
                      onMouseDown={() => { setIndustry(s); setSectorOpen(false); }}
                      className="block w-full truncate px-3 py-1.5 text-left text-[13px] font-medium text-[var(--ios26-text)] hover:bg-black/[0.05] dark:hover:bg-white/10"
                    >
                      {s}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-neutral-500">{t('newproject.round')}</label>
              <input
                value={round}
                onChange={(e) => setRound(e.target.value)}
                placeholder={t('newproject.roundPlaceholder')}
                className="ios26-input w-full rounded-[14px] px-3 py-2.5 text-sm font-medium text-neutral-900 outline-none placeholder:text-neutral-400"
              />
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-neutral-500">{t('newproject.desc')}</label>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={2}
              placeholder={t('newproject.descPlaceholder')}
              className="ios26-input w-full resize-none rounded-[14px] px-3 py-2.5 text-sm font-medium text-neutral-900 outline-none placeholder:text-neutral-400"
            />
          </div>

          {/* 批量上传：点击 or 拖拽，多文件 */}
          <label
            onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
            onDragLeave={(e) => { e.preventDefault(); setDragOver(false); }}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              addFiles(Array.from(e.dataTransfer.files ?? []));
            }}
            className={`ios26-card-subtle flex cursor-pointer flex-col items-center justify-center rounded-[18px] border-dashed py-6 transition-colors ${
              dragOver ? 'border-black/30 bg-black/[0.04]' : 'hover:border-black/20'
            }`}
          >
            <input
              type="file"
              multiple
              accept={ACCEPT_EXT}
              className="hidden"
              onChange={(e) => {
                addFiles(Array.from(e.target.files ?? []));
                e.currentTarget.value = '';
              }}
            />
            <UploadCloud size={22} className="mb-2 text-neutral-400" />
            <span className="text-sm font-medium text-neutral-700">
              {dragOver ? t('newproject.dropActive') : t('newproject.dropHint')}
            </span>
            <span className="mt-0.5 text-xs text-neutral-400">{t('newproject.formats')}</span>
          </label>

          {/* 已选文件列表：限高滚动，避免多选把弹窗撑出屏幕 */}
          {files.length > 0 && (
            <div className="custom-scrollbar max-h-44 space-y-1.5 overflow-y-auto pr-0.5">
              {files.map((f, i) => (
                <div key={`${f.name}_${f.size}`} className="flex items-center gap-2 rounded-[12px] bg-black/[0.03] px-3 py-2">
                  <FileText size={14} className="flex-shrink-0 text-neutral-400" />
                  <span className="min-w-0 flex-1 truncate text-xs font-medium text-neutral-700">{f.name}</span>
                  <button
                    type="button"
                    onClick={() => setFiles((prev) => prev.filter((_, idx) => idx !== i))}
                    title={t('newproject.remove')}
                    className="ios26-icon-button flex-shrink-0 rounded-[8px] p-1 text-neutral-400 hover:text-red-500"
                  >
                    <X size={13} />
                  </button>
                </div>
              ))}
            </div>
          )}
          </div>
        </div>

        <div className="flex flex-shrink-0 gap-3 p-6 pt-3">
          <button
            onClick={onClose}
            className="flex-1 rounded-[14px] bg-neutral-100 py-2.5 text-sm font-bold text-neutral-700 hover:bg-neutral-200"
          >
            {t('common.cancel')}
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
                <Sparkles size={15} /> {t('newproject.submit')}
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
