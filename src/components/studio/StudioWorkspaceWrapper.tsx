import React, { useState, useEffect, useCallback } from 'react';
import {
  useSongProjects,
  canManageStudioEntity,
} from '../../hooks/useSongProjects';
import { SongProject, StemCategory, ProjectStatus, CollaboratorRole } from '../../types/studio';
import { registerBackHandler } from '../../utils/swipeBackRegistry';
import { SongProjectDashboard } from './SongProjectDashboard';
import { SongWorkspace } from './SongWorkspace';

export interface StudioWorkspaceWrapperProps {
  activeBand?: any;
  activeBandId?: string;
  userProfile?: any;
  bandViewMode?: 'simple' | 'full';
  activeClearanceLevel?: number;
  onBack?: () => void;
  triggerNotification?: (msg: string) => void;
}

export const StudioWorkspaceWrapper: React.FC<StudioWorkspaceWrapperProps> = ({
  activeBand,
  activeBandId,
  userProfile,
  bandViewMode = 'full',
  activeClearanceLevel,
  triggerNotification,
}) => {
  const resolvedBandId = String(activeBand?.id || activeBandId || '').trim();
  const resolvedBandName = String(activeBand?.name || 'Active Band').trim();

  const {
    projects,
    activeProject,
    loading,
    createProject,
    updateProject,
    deleteProject,
    inviteCollaborator,
    removeCollaborator,
    uploadStemTrack,
    addStemVersion,
    updateStemTrack,
    deleteStemTrack,
    deleteStemVersion,
    addTimestampComment,
    selectProject,
  } = useSongProjects({
    bandId: resolvedBandId,
    activeBand,
    userProfile,
    activeClearanceLevel,
    onNotify: triggerNotification,
  });

  const [workspaceMode, setWorkspaceMode] = useState<boolean>(false);

  // Reset open session view whenever the user switches bands so stems never bleed across bands
  useEffect(() => {
    setWorkspaceMode(false);
  }, [resolvedBandId]);

  // Android hardware back & swipe-back: exit open song session back to Studio dashboard
  useEffect(() => {
    if (!workspaceMode || !activeProject) return;
    return registerBackHandler('studio-workspace-session', {
      priority: 20,
      canGoBack: () => true,
      goBack: () => setWorkspaceMode(false),
    });
  }, [workspaceMode, activeProject]);

  const canManageProject = useCallback(
    (project: SongProject) =>
      canManageStudioEntity({
        entityCreatedBy: project.created_by,
        userProfile,
        activeBand,
        activeClearanceLevel,
      }),
    [userProfile, activeBand, activeClearanceLevel]
  );

  const handleSelectProject = (projectId: string) => {
    selectProject(projectId);
    setWorkspaceMode(true);
  };

  const handleCreateProject = async (data: {
    title: string;
    bpm: number;
    musical_key: string;
    time_signature?: string;
    status: ProjectStatus;
    description?: string;
  }) => {
    const proj = await createProject(data);
    if (proj) {
      triggerNotification?.(`Session "${data.title}" initialized`);
      setWorkspaceMode(true);
    }
  };

  const handleDeleteProject = async (projectId: string): Promise<boolean> => {
    const deleted = await deleteProject(projectId);
    if (deleted && activeProject?.id === projectId) {
      setWorkspaceMode(false);
    }
    return deleted;
  };

  const handleInvite = async (
    projectId: string,
    collabData: { handle_or_email: string; access_level: CollaboratorRole; track_role: string }
  ) => {
    await inviteCollaborator(projectId, collabData);
    triggerNotification?.(`Studio invite sent to ${collabData.handle_or_email}`);
  };

  const handleUploadStem = async (
    projectId: string,
    stemData: {
      title: string;
      track_role?: string;
      instrument_category?: StemCategory;
      file: File | string;
      notes?: string;
      onProgress?: (pct: number) => void;
    }
  ) => {
    await uploadStemTrack(projectId, stemData);
    triggerNotification?.(`Stem "${stemData.title}" uploaded to Audio Vault`);
  };

  const handleAddVersion = async (
    projectId: string,
    stemId: string,
    file: File | string,
    notes?: string,
    onProgress?: (pct: number) => void
  ) => {
    await addStemVersion(projectId, stemId, file, notes, onProgress);
    triggerNotification?.('New stem take uploaded');
  };

  if (workspaceMode && activeProject) {
    return (
      <SongWorkspace
        project={activeProject}
        bandName={resolvedBandName}
        bandViewMode={bandViewMode}
        canManageProject={canManageProject(activeProject)}
        onBack={() => setWorkspaceMode(false)}
        onUpdateProject={updateProject}
        onDeleteProject={handleDeleteProject}
        onInviteCollaborator={handleInvite}
        onRemoveCollaborator={removeCollaborator}
        onUploadStem={handleUploadStem}
        onAddStemVersion={handleAddVersion}
        onUpdateStemTrack={updateStemTrack}
        onDeleteStemTrack={deleteStemTrack}
        onDeleteStemVersion={deleteStemVersion}
        onAddTimestampComment={(projectId, stemId, sec, comment) => {
          addTimestampComment(projectId, stemId, sec, comment);
          const mins = Math.floor(sec / 60);
          const secs = Math.floor(sec % 60);
          triggerNotification?.(`Mix note pinned @ ${mins}:${secs < 10 ? '0' : ''}${secs}`);
        }}
        triggerNotification={triggerNotification}
      />
    );
  }

  return (
    <SongProjectDashboard
      bandId={resolvedBandId}
      bandName={resolvedBandName}
      activeBand={activeBand}
      userProfile={userProfile}
      bandViewMode={bandViewMode}
      activeClearanceLevel={activeClearanceLevel}
      projects={projects}
      loading={loading}
      canManageProject={canManageProject}
      onSelectProject={handleSelectProject}
      onCreateProject={handleCreateProject}
      onDeleteProject={handleDeleteProject}
      triggerNotification={triggerNotification}
    />
  );
};

export default StudioWorkspaceWrapper;
