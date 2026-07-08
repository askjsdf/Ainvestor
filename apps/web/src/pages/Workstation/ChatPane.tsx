/**
 * 聊天内容区：按当前激活的对话渲染对应视图。
 * 对话的切换与新建统一由左侧「对话」侧边栏承担（本组件不再有顶部 Tab 条）。
 */
import type { Report } from '@ainvestor/shared';
import { useWorkstationStore } from '@/store/workstationStore';
import { ChatView } from './ChatView';
import { ExpertChatView } from './ExpertChatView';
import { CustomChatView } from './CustomChatView';

export function ChatPane({ onOpenReport }: { onOpenReport: (r: Report) => void }) {
  const focusedAgentId = useWorkstationStore((s) => s.focusedAgentId);
  const activeConvId = useWorkstationStore((s) => s.activeConvId);

  return (
    <div className="h-full">
      {activeConvId ? (
        <CustomChatView convId={activeConvId} />
      ) : focusedAgentId ? (
        <ExpertChatView agentId={focusedAgentId} onOpenReport={onOpenReport} />
      ) : (
        <ChatView onOpenReport={onOpenReport} />
      )}
    </div>
  );
}
