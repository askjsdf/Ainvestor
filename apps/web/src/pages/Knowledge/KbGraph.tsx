/** 全局知识库力导向网络图（懒加载：react-force-graph-2d 只进本 chunk）。 */
import { useEffect, useMemo, useRef, useState } from 'react';
import ForceGraph2D from 'react-force-graph-2d';
import type { KbNote, KbLink } from '@/services/client';

interface GNode {
  id: string;
  title: string;
  category: string;
  deg: number;
  r: number;
  x?: number;
  y?: number;
}

export function KbGraph({
  notes,
  links,
  query,
  dark,
  onSelect,
}: {
  notes: KbNote[];
  links: KbLink[];
  query: string;
  dark: boolean;
  onSelect: (id: string) => void;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setSize({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  const graph = useMemo(() => {
    const ids = new Set(notes.map((n) => n.id));
    const linkPairs = links.filter((l) => ids.has(l.source) && ids.has(l.target));
    const deg = new Map<string, number>();
    for (const l of linkPairs) {
      deg.set(l.source, (deg.get(l.source) ?? 0) + 1);
      deg.set(l.target, (deg.get(l.target) ?? 0) + 1);
    }
    const nodes: GNode[] = notes.map((n) => {
      const d = deg.get(n.id) ?? 0;
      return { id: n.id, title: n.title, category: n.category, deg: d, r: 3 + Math.sqrt(d) * 1.6 };
    });
    // 克隆链接对象（force-graph 会原地改写）
    return { nodes, links: linkPairs.map((l) => ({ source: l.source, target: l.target })) };
  }, [notes, links]);

  const q = query.trim().toLowerCase();
  // 单色（Obsidian 风）：明暗自适应，节点亮度/深浅由「连接数」决定，核心节点更突出
  const labelColor = dark ? 'rgba(228,228,231,0.85)' : 'rgba(39,39,42,0.85)';
  const linkColor = dark ? 'rgba(255,255,255,0.09)' : 'rgba(0,0,0,0.10)';
  const nodeRgb = dark ? '244,244,245' : '39,39,42';

  return (
    <div ref={wrapRef} className="h-full w-full">
      {size.w > 0 && (
        <ForceGraph2D
          width={size.w}
          height={size.h}
          graphData={graph}
          backgroundColor="rgba(0,0,0,0)"
          nodeRelSize={4}
          linkColor={() => linkColor}
          linkWidth={0.5}
          cooldownTicks={120}
          d3VelocityDecay={0.35}
          onNodeClick={(n: object) => onSelect((n as GNode).id)}
          nodePointerAreaPaint={(node: object, color: string, ctx: CanvasRenderingContext2D) => {
            const n = node as GNode;
            ctx.fillStyle = color;
            ctx.beginPath();
            ctx.arc(n.x ?? 0, n.y ?? 0, n.r + 2, 0, 2 * Math.PI);
            ctx.fill();
          }}
          nodeCanvasObject={(node: object, ctx: CanvasRenderingContext2D, globalScale: number) => {
            const n = node as GNode;
            const matched = !q || n.title.toLowerCase().includes(q);
            // 明暗由连接数决定：叶子偏淡、核心偏亮/深
            const t = Math.min(1, n.deg / 8);
            const degAlpha = (dark ? 0.5 + 0.5 * t : 0.55 + 0.45 * t) * (matched ? 1 : 0.16);
            ctx.globalAlpha = degAlpha;
            ctx.beginPath();
            ctx.arc(n.x ?? 0, n.y ?? 0, n.r, 0, 2 * Math.PI);
            ctx.fillStyle = `rgb(${nodeRgb})`;
            ctx.fill();
            // 标签：hub（专家/概览/高度数）常显，其余放大后显
            const isHub = n.category === 'agents' || n.category === 'dashboard' || n.deg >= 6;
            if (matched && (isHub || globalScale > 1.8)) {
              const fontSize = Math.min(4.5, 11 / globalScale);
              ctx.font = `${fontSize}px -apple-system, "PingFang SC", sans-serif`;
              ctx.fillStyle = labelColor;
              ctx.textBaseline = 'middle';
              const label = n.title.length > 18 ? n.title.slice(0, 18) + '…' : n.title;
              ctx.fillText(label, (n.x ?? 0) + n.r + 1.5, n.y ?? 0);
            }
            ctx.globalAlpha = 1;
          }}
        />
      )}
    </div>
  );
}

export default KbGraph;
