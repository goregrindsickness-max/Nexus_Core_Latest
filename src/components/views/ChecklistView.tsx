import React from 'react';
import TourChecklistView from '../portals/Band/TourChecklistView';
import { ChecklistItem, BankItem, Show } from '../../types';

export interface ChecklistViewProps {
  onBack: () => void;
  checklistItems: ChecklistItem[];
  setChecklistItems: React.Dispatch<React.SetStateAction<ChecklistItem[]>>;
  checklistBank: BankItem[];
  setChecklistBank: React.Dispatch<React.SetStateAction<BankItem[]>>;
  triggerNotification: (msg: string) => void;
  addLog: (msg: string) => void;
  activeBandId?: string;
  activeBandName?: string;
  shows?: Show[];
}

export const ChecklistView: React.FC<ChecklistViewProps> = ({
  onBack,
  checklistItems,
  setChecklistItems,
  checklistBank,
  setChecklistBank,
  triggerNotification,
  addLog,
  activeBandId,
  activeBandName,
  shows,
}) => {
  return (
    <div className="flex-grow overflow-y-auto">
      <TourChecklistView
        onBack={onBack}
        activeItems={checklistItems}
        setActiveItems={setChecklistItems}
        bankItems={checklistBank}
        setBankItems={setChecklistBank}
        triggerNotification={triggerNotification}
        addLog={addLog}
        activeBandId={activeBandId}
        activeBandName={activeBandName}
        shows={shows}
      />
    </div>
  );
};

export default ChecklistView;
