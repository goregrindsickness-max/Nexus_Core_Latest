import React from 'react';
import { MessageSquare } from 'lucide-react';
import { getForumAccentClasses } from './ForumFilterHeader';

export interface ForumEmptyStateProps {
  onStartDiscussion: () => void;
  workspaceRole?: string;
}

export const ForumEmptyState: React.FC<ForumEmptyStateProps> = ({
  onStartDiscussion,
  workspaceRole,
}) => {
  const accent = getForumAccentClasses(workspaceRole);

  return (
    <div className="text-center py-14 px-6 sm:px-8 space-y-3">
      <MessageSquare className="w-8 h-8 text-zinc-600 mx-auto" />
      <h4 className="text-sm font-bold uppercase text-white font-mono">No Discussions Found</h4>
      <p className="text-xs text-zinc-500 max-w-sm mx-auto">
        No threads match your current filter or search criteria. Be the first to start a discussion!
      </p>
      <button
        type="button"
        onClick={onStartDiscussion}
        className={`px-4 py-2 ${accent.postButton} text-xs font-black uppercase tracking-wider rounded-xl transition-colors cursor-pointer`}
      >
        + Start New Discussion
      </button>
    </div>
  );
};
