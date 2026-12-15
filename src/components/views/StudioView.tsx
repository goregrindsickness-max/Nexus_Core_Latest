import React from 'react';
import StudioWorkspaceWrapper from '../studio/StudioWorkspaceWrapper';

export interface StudioViewProps {
  activeBand?: any;
  activeBandId?: string;
  userProfile?: any;
  bandViewMode?: 'simple' | 'full';
  activeClearanceLevel?: number;
  onBack: () => void;
  triggerNotification: (msg: string) => void;
}

export const StudioView: React.FC<StudioViewProps> = ({
  activeBand,
  activeBandId,
  userProfile,
  bandViewMode = 'full',
  activeClearanceLevel,
  onBack,
  triggerNotification,
}) => {
  return (
    <div className="flex-grow bg-[#090a0f] pb-[calc(4rem+env(safe-area-inset-bottom))]">
      <StudioWorkspaceWrapper
        activeBand={activeBand}
        activeBandId={activeBandId}
        userProfile={userProfile}
        bandViewMode={bandViewMode}
        activeClearanceLevel={activeClearanceLevel}
        onBack={onBack}
        triggerNotification={triggerNotification}
      />
    </div>
  );
};

export default StudioView;
