import { useEffect } from 'react';
import { AGENTS, type Report } from '@ainvestor/shared';
import { useWorkstationStore } from '@/store/workstationStore';
import { OfficeView } from './OfficeView';
import { ChatPane } from './ChatPane';
import { DocView } from './DocView';
import { ChatComposer } from './ChatComposer';
import { OverviewView } from './OverviewView';
import { NotesView } from './NotesView';

export type AnalysisMode = 'overview' | 'office' | 'chat' | 'notes';

interface Props {
  openReport: Report | null;
  onCloseReport: () => void;
  onOpenReport: (r: Report) => void;
  mode: AnalysisMode;
  onModeChange: (mode: AnalysisMode) => void;
}

export function AnalysisStage({ openReport, onCloseReport, onOpenReport, mode, onModeChange }: Props) {
  const sendTeamMessage = useWorkstationStore((s) => s.sendTeamMessage);
  const sendPrivateMessage = useWorkstationStore((s) => s.sendPrivateMessage);
  const sendConversationMessage = useWorkstationStore((s) => s.sendConversationMessage);
  const focusedAgentId = useWorkstationStore((s) => s.focusedAgentId);
  const activeConvId = useWorkstationStore((s) => s.activeConvId);
  const runStatus = useWorkstationStore((s) => s.run?.status);

  // 工作流开始 → 自动切到聊天视图，方便用户看 agent 卡片
  useEffect(() => {
    if (runStatus === 'running') onModeChange('chat');
  }, [runStatus, onModeChange]);

  // 聊天视图下：自定义群聊激活 → 发群聊；聚焦专家 → 发私聊；否则发团队
  const customActive = mode === 'chat' && !!activeConvId;
  const privateActive = mode === 'chat' && !activeConvId && !!focusedAgentId;

  return (
    <div className="relative flex flex-1 flex-col overflow-hidden">
      {/* 内容区 */}
      <div className="relative flex-1 overflow-hidden">
        {openReport ? (
          <DocView report={openReport} onBack={onCloseReport} />
        ) : mode === 'overview' ? (
          <OverviewView />
        ) : mode === 'notes' ? (
          <NotesView />
        ) : mode === 'office' ? (
          <OfficeView onOpenConversation={() => onModeChange('chat')} />
        ) : (
          <ChatPane onOpenReport={onOpenReport} />
        )}
      </div>

      {/* 命令栏（总览/笔记页不显示） */}
      {!openReport && mode !== 'overview' && mode !== 'notes' && (
        <div className="px-4 py-3">
          {customActive && activeConvId ? (
            <ChatComposer
              key={activeConvId}
              enableMentions
              placeholder="在此群聊发言（@ 指定成员，不 @ 则全体依次作答；回形针引用资料/报告）…"
              onSend={(text, mentions, refs) => void sendConversationMessage(text, mentions, refs)}
            />
          ) : privateActive && focusedAgentId ? (
            <ChatComposer
              key={focusedAgentId}
              placeholder={`问 ${AGENTS[focusedAgentId]?.nickname ?? '专家'} 点什么（回形针可引用资料/报告）…`}
              onSend={(text, _mentions, refs) => void sendPrivateMessage(focusedAgentId, text, refs)}
            />
          ) : (
            <ChatComposer
              key="team"
              enableMentions
              placeholder="告诉投资总监你的分析重点（@ 可指定专家，回形针引用资料/报告）…"
              onSend={(text, mentions, refs) => {
                void sendTeamMessage(text, mentions, refs);
                onModeChange('chat');
              }}
            />
          )}
        </div>
      )}
    </div>
  );
}
