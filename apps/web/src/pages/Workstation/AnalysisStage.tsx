import { useEffect } from 'react';
import { type Report } from '@ainvestor/shared';
import { useWorkstationStore } from '@/store/workstationStore';
import { OfficeView } from './OfficeView';
import { ChatView } from './ChatView';
import { DocView } from './DocView';
import { AgentInspector } from './AgentInspector';
import { ChatComposer } from './ChatComposer';
import { OverviewView } from './OverviewView';

export type AnalysisMode = 'overview' | 'office' | 'chat';

interface Props {
  openReport: Report | null;
  onCloseReport: () => void;
  onOpenReport: (r: Report) => void;
  mode: AnalysisMode;
  onModeChange: (mode: AnalysisMode) => void;
}

export function AnalysisStage({ openReport, onCloseReport, onOpenReport, mode, onModeChange }: Props) {
  const sendTeamMessage = useWorkstationStore((s) => s.sendTeamMessage);
  const focusedAgentId = useWorkstationStore((s) => s.focusedAgentId);
  const runStatus = useWorkstationStore((s) => s.run?.status);

  // 工作流开始 → 自动切到聊天视图，方便用户看 agent 卡片
  useEffect(() => {
    if (runStatus === 'running') onModeChange('chat');
  }, [runStatus, onModeChange]);

  return (
    <div className="relative flex flex-1 flex-col overflow-hidden">
      {/* 内容区 */}
      <div className="relative flex-1 overflow-hidden">
        {openReport ? (
          <DocView report={openReport} onBack={onCloseReport} />
        ) : mode === 'overview' ? (
          <OverviewView />
        ) : mode === 'office' ? (
          <OfficeView onOpenConversation={() => onModeChange('chat')} />
        ) : (
          <ChatView onOpenReport={onOpenReport} />
        )}
        {/* 专家私聊侧滑面板（独立上下文） */}
        {!openReport && focusedAgentId && mode !== 'overview' && <AgentInspector agentId={focusedAgentId} />}
      </div>

      {/* 命令栏（总览页不显示，避免与总览操作冲突） */}
      {!openReport && mode !== 'overview' && (
        <div className="px-4 py-3">
          <ChatComposer
            enableMentions
            placeholder="告诉投资总监你的分析重点（@ 可指定专家，回形针引用资料/报告）…"
            onSend={(text, mentions, refs) => {
              void sendTeamMessage(text, mentions, refs);
              onModeChange('chat');
            }}
          />
        </div>
      )}
    </div>
  );
}
