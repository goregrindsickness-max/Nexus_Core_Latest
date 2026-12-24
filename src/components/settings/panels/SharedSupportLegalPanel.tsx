import React from 'react';
import { FileText, LifeBuoy } from 'lucide-react';
import HelpDeskView from '../../HelpDeskView';
import TermsOfServiceView from '../../TermsOfServiceView';
import { useNotificationStore } from '../../../store/useNotificationStore';
import { SettingsShellCard, useSettingsAccent } from '../SettingsShell';
import { PersistedWorkspaceKey } from '../../../utils/workspacePreference';

export interface SharedSupportLegalPanelProps {
  workspace?: PersistedWorkspaceKey | string;
  portalType?: 'band' | 'promoter' | 'creative' | 'label' | 'fan';
  /** 'cards' renders two expandable SettingsShellCards (Help Desk + Terms of Service); 'embedded' renders inline subsections inside an existing card. */
  mode?: 'cards' | 'embedded';
  helpExpanded?: boolean;
  onToggleHelp?: () => void;
  termsExpanded?: boolean;
  onToggleTerms?: () => void;
  helpCardId?: string;
  termsCardId?: string;
  helpTitle?: string;
  helpSubtitle?: string;
  termsTitle?: string;
  termsSubtitle?: string;
  defaultTermsCollapsed?: boolean;
}

/**
 * Shared Support & Legal panel (Help Desk + Terms of Service) wired directly to
 * `useNotificationStore.showToast` with dynamic workspace accent styling.
 */
export const SharedSupportLegalPanel: React.FC<SharedSupportLegalPanelProps> = ({
  workspace,
  portalType = 'band',
  mode = 'cards',
  helpExpanded = false,
  onToggleHelp = () => {},
  termsExpanded = false,
  onToggleTerms = () => {},
  helpCardId,
  termsCardId,
  helpTitle = 'Help Desk',
  helpSubtitle = 'Guides, troubleshooting & direct support',
  termsTitle = 'Terms of Service',
  termsSubtitle = 'Platform policies, privacy shield & content rights',
  defaultTermsCollapsed = false,
}) => {
  const accent = useSettingsAccent(workspace || (portalType === 'fan' ? 'fan_only' : portalType));
  const notify = (msg: string) => useNotificationStore.getState().showToast(msg, 'info');

  if (mode === 'embedded') {
    return (
      <div className="space-y-6">
        <div className="space-y-2.5">
          <span
            className={`text-[9.5px] uppercase font-mono tracking-widest font-bold block ${accent.textClass}`}
          >
            {helpTitle}
          </span>
          <div className="bg-[#090a0f] border border-white/[0.08] rounded-xl overflow-hidden">
            <HelpDeskView
              onBack={() => {}}
              triggerNotification={notify}
              portalType={portalType as any}
              isEmbedded
            />
          </div>
        </div>

        <hr className="border-white/[0.07]" />

        <div className="space-y-2.5">
          <span
            className={`text-[9.5px] uppercase font-mono tracking-widest font-bold block ${accent.textClass}`}
          >
            {termsTitle}
          </span>
          <div className="bg-[#090a0f] border border-white/[0.08] rounded-xl overflow-hidden">
            <TermsOfServiceView
              onBack={() => {}}
              triggerNotification={notify}
              isEmbedded
              defaultSectionsCollapsed={defaultTermsCollapsed}
            />
          </div>
        </div>
      </div>
    );
  }

  return (
    <>
      <SettingsShellCard
        id={helpCardId}
        workspace={workspace || (portalType === 'fan' ? 'fan_only' : portalType)}
        title={helpTitle}
        subtitle={helpSubtitle}
        icon={<LifeBuoy className="w-4 h-4" />}
        tone="neutral"
        isExpanded={helpExpanded}
        onToggle={onToggleHelp}
      >
        <div className="bg-[#090a0f]">
          <HelpDeskView
            onBack={() => {}}
            triggerNotification={notify}
            portalType={portalType as any}
            isEmbedded
          />
        </div>
      </SettingsShellCard>

      <SettingsShellCard
        id={termsCardId}
        workspace={workspace || (portalType === 'fan' ? 'fan_only' : portalType)}
        title={termsTitle}
        subtitle={termsSubtitle}
        icon={<FileText className="w-4 h-4" />}
        tone="neutral"
        isExpanded={termsExpanded}
        onToggle={onToggleTerms}
      >
        <div className="bg-[#090a0f]">
          <TermsOfServiceView
            onBack={() => {}}
            triggerNotification={notify}
            isEmbedded
            defaultSectionsCollapsed={defaultTermsCollapsed}
          />
        </div>
      </SettingsShellCard>
    </>
  );
};
