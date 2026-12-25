import React from 'react';
import { Image as ImageIcon } from 'lucide-react';

export interface PhotoPitEmptyStateProps {
  selectedFolder: string;
}

export const PhotoPitEmptyState: React.FC<PhotoPitEmptyStateProps> = ({
  selectedFolder,
}) => (
  <div className="flex flex-col items-center justify-center py-16 text-center border border-dashed border-zinc-900 rounded-2xl bg-zinc-950/10">
    <div className="w-12 h-12 rounded-full bg-zinc-950/60 border border-zinc-900 flex items-center justify-center text-zinc-500 mb-3">
      <ImageIcon className="w-5 h-5" />
    </div>
    <h4 className="text-sm font-bold text-white uppercase tracking-wider">No Images Found</h4>
    <p className="text-xs text-zinc-550 max-w-xs mt-1">
      {selectedFolder === 'All Photos'
        ? 'No photos uploaded yet in the vault.'
        : `This folder ("${selectedFolder}") is currently empty.`} Upload a photo to fill it up!
    </p>
  </div>
);
