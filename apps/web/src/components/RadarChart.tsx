import {
  Radar,
  RadarChart as ReRadarChart,
  PolarGrid,
  PolarAngleAxis,
  ResponsiveContainer,
} from 'recharts';
import type { RadarPoint } from '@ainvestor/shared';
import { useUiStore } from '@/store/uiStore';

interface Props {
  data: RadarPoint[];
  color?: string;
  /** 是否显示维度标签 */
  showLabels?: boolean;
}

export function RadarChart({ data, color, showLabels = true }: Props) {
  // recharts 颜色走 SVG 属性、不吃 CSS 变量，因此按主题动态取色，保证暗色下可见
  const theme = useUiStore((s) => s.theme);
  const isDark = theme === 'dark';
  const polyColor = color ?? (isDark ? '#e4e4e7' : '#050505');
  const gridStroke = isDark ? 'rgba(255,255,255,0.22)' : '#e2e8f0';
  const labelFill = isDark ? '#a1a1aa' : '#737373';
  const scoreFill = isDark ? '#f4f4f5' : '#0a0a0a';

  const CustomTick = ({ x, y, cx, cy, payload }: any) => {
    const point = data.find((p) => p.subject === payload.value);
    const score = point ? point.score : 0;
    const dx = x - cx;
    const dy = y - cy;
    const textAnchor = dx > 6 ? 'start' : dx < -6 ? 'end' : 'middle';
    const yNudge = Math.abs(dx) < 6 && dy < 0 ? -3 : 0;

    return (
      <g>
        <text
          x={x}
          y={y + yNudge - 5}
          textAnchor={textAnchor}
          dominantBaseline="middle"
          fill={labelFill}
          fontSize={8}
          fontWeight={600}
        >
          {payload.value}
        </text>
        <text
          x={x}
          y={y + yNudge + 6}
          textAnchor={textAnchor}
          dominantBaseline="middle"
          fill={scoreFill}
          fontSize={9}
          fontWeight={800}
        >
          {score}
        </text>
      </g>
    );
  };

  return (
    <ResponsiveContainer width="100%" height="100%">
      <ReRadarChart data={data} cx="50%" cy="50%" outerRadius={showLabels ? '55%' : '75%'}>
        <PolarGrid stroke={gridStroke} />
        {showLabels && (
          <PolarAngleAxis
            dataKey="subject"
            tickLine={false}
            tick={(props: any) => <CustomTick {...props} />}
          />
        )}
        <Radar dataKey="score" stroke={polyColor} fill={polyColor} fillOpacity={isDark ? 0.24 : 0.18} strokeWidth={2} />
      </ReRadarChart>
    </ResponsiveContainer>
  );
}
