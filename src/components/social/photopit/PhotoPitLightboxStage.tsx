import React, { useEffect } from 'react';
import { X, ZoomIn, ZoomOut, RotateCcw } from 'lucide-react';
import { usePinchZoom } from '../../../hooks/usePinchZoom';

export interface PhotoPitLightboxStageProps {
  imageUrl: string;
  onClose: () => void;
}

export const PhotoPitLightboxStage: React.FC<PhotoPitLightboxStageProps> = ({
  imageUrl,
  onClose,
}) => {
  const {
    scale,
    reset,
    zoomIn,
    zoomOut,
    containerProps,
    imageStyle,
  } = usePinchZoom({ minScale: 1, maxScale: 4 });

  useEffect(() => {
    reset();
  }, [imageUrl, reset]);

  return (
    <div
      className="flex-1 bg-[#090a0f] flex items-center justify-center relative overflow-hidden min-h-[300px] md:min-h-[500px] select-none"
      {...containerProps}
    >
      <div className="absolute top-4 right-4 z-20 flex items-center gap-1 bg-[#090a0f]/85 backdrop-blur-md border border-zinc-800 rounded-xl p-1 shadow-lg pointer-events-auto">
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); zoomOut(0.5); }}
          className="p-1.5 text-zinc-300 hover:text-white hover:bg-zinc-800 rounded-lg transition-colors cursor-pointer"
          title="Zoom Out (-)"
        >
          <ZoomOut className="w-3.5 h-3.5" />
        </button>
        <span className="text-[10px] font-mono font-bold tabular-nums text-zinc-300 px-1 min-w-[36px] text-center select-none">
          {Math.round(scale * 100)}%
        </span>
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); zoomIn(0.5); }}
          className="p-1.5 text-zinc-300 hover:text-white hover:bg-zinc-800 rounded-lg transition-colors cursor-pointer"
          title="Zoom In (+)"
        >
          <ZoomIn className="w-3.5 h-3.5" />
        </button>
        {scale > 1.05 && (
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); reset(); }}
            className="p-1.5 text-rose-400 hover:text-rose-300 hover:bg-rose-950/40 rounded-lg transition-colors cursor-pointer"
            title="Reset Zoom"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      <button
        type="button"
        onClick={onClose}
        className="absolute top-4 left-4 z-20 w-9 h-9 rounded-full bg-[#090a0f]/80 border border-zinc-800 text-white flex items-center justify-center hover:bg-zinc-900 transition-all cursor-pointer shadow-lg pointer-events-auto"
        title="Close Photo Pit Lightbox"
      >
        <X className="w-4 h-4" />
      </button>

      <img
        src={imageUrl}
        alt="Photo Pit View"
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        className={`max-w-full max-h-[80vh] object-contain select-none animate-fade-in ${
          scale > 1 ? 'cursor-grab active:cursor-grabbing' : 'cursor-zoom-in'
        }`}
        style={imageStyle}
        draggable={false}
      />
    </div>
  );
};
