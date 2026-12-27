import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ShoppingCart, X } from 'lucide-react';
import {
  normalizeScopeId,
  readScopedStorageItem,
  writeScopedStorageItem,
} from '../../utils/scopedStorage';
import { CLIPS_VIEW_VISIBILITY_EVENT } from './player/sceneRadioHelpers';

const POSITION_SCOPE_BASE = 'nexus_floating_cart_pos_v1';
const POSITION_GUEST_KEY = 'nexus_floating_cart_pos_guest_v1';
const BUBBLE_SIZE = 56;
const EDGE_MARGIN = 14;
const TOP_SAFE_MARGIN = 76;
const DEFAULT_BOTTOM_CLEARANCE = 128; // Clears Scene Radio bar (~76px) + safe area + breathing room
const DRAG_THRESHOLD_PX = 10;
const EDGE_SNAP_DISTANCE = 84;
const POST_DRAG_CLICK_SUPPRESS_MS = 400;

export interface FloatingCartBubbleProps {
  itemCount: number;
  savedCount?: number;
  isCartOpen: boolean;
  isDismissed: boolean;
  hiddenForClips?: boolean;
  userId?: string | null;
  onOpenCart: () => void;
  onDismiss: () => void;
}

interface BubblePos {
  x: number;
  y: number;
}

function getViewportSize(): { width: number; height: number } {
  if (typeof window === 'undefined') return { width: 390, height: 844 };
  const vv = window.visualViewport;
  return {
    width: Math.round(vv?.width || window.innerWidth || 390),
    height: Math.round(vv?.height || window.innerHeight || 844),
  };
}

function clampPosition(pos: BubblePos): BubblePos {
  const { width, height } = getViewportSize();
  const maxX = Math.max(EDGE_MARGIN, width - BUBBLE_SIZE - EDGE_MARGIN);
  const maxY = Math.max(TOP_SAFE_MARGIN, height - BUBBLE_SIZE - 24);
  return {
    x: Math.min(Math.max(pos.x, EDGE_MARGIN), maxX),
    y: Math.min(Math.max(pos.y, TOP_SAFE_MARGIN), maxY),
  };
}

function getDefaultPosition(): BubblePos {
  const { width, height } = getViewportSize();
  return clampPosition({
    x: width - BUBBLE_SIZE - EDGE_MARGIN,
    y: height - BUBBLE_SIZE - DEFAULT_BOTTOM_CLEARANCE,
  });
}

function readPersistedPosition(userId?: string | null): BubblePos | null {
  try {
    const cleanUid = normalizeScopeId(userId);
    const raw = cleanUid
      ? readScopedStorageItem(POSITION_SCOPE_BASE, cleanUid)
      : typeof window !== 'undefined'
        ? localStorage.getItem(POSITION_GUEST_KEY)
        : null;
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      parsed &&
      typeof parsed.x === 'number' &&
      typeof parsed.y === 'number' &&
      Number.isFinite(parsed.x) &&
      Number.isFinite(parsed.y)
    ) {
      return clampPosition({ x: parsed.x, y: parsed.y });
    }
    return null;
  } catch {
    return null;
  }
}

function persistPosition(pos: BubblePos, userId?: string | null): void {
  const serialized = JSON.stringify({ x: Math.round(pos.x), y: Math.round(pos.y) });
  const cleanUid = normalizeScopeId(userId);
  try {
    if (cleanUid) {
      writeScopedStorageItem(POSITION_SCOPE_BASE, cleanUid, serialized);
    } else if (typeof window !== 'undefined') {
      localStorage.setItem(POSITION_GUEST_KEY, serialized);
    }
  } catch {
    // ignore storage errors
  }
}

export const FloatingCartBubble: React.FC<FloatingCartBubbleProps> = ({
  itemCount,
  savedCount = 0,
  isCartOpen,
  isDismissed,
  hiddenForClips = false,
  userId,
  onOpenCart,
  onDismiss,
}) => {
  const [position, setPosition] = useState<BubblePos>(
    () => readPersistedPosition(userId) || getDefaultPosition()
  );
  const [isDragging, setIsDragging] = useState(false);
  const [isSnapping, setIsSnapping] = useState(false);
  const [isClipsActive, setIsClipsActive] = useState(false);

  const userIdRef = useRef<string | null | undefined>(userId);
  userIdRef.current = userId;

  const dragRef = useRef<{
    pointerId: number | null;
    startClientX: number;
    startClientY: number;
    originX: number;
    originY: number;
    hasMoved: boolean;
  }>({
    pointerId: null,
    startClientX: 0,
    startClientY: 0,
    originX: 0,
    originY: 0,
    hasMoved: false,
  });

  const suppressNextClickRef = useRef(false);
  const lastDragEndTimeRef = useRef(0);
  const cleanupListenersRef = useRef<(() => void) | null>(null);

  // Re-hydrate position if signed-in user changes
  useEffect(() => {
    const saved = readPersistedPosition(userId);
    setPosition(saved || getDefaultPosition());
  }, [userId]);

  // Ensure window pointer listeners are removed if bubble unmounts mid-gesture
  useEffect(() => {
    return () => {
      cleanupListenersRef.current?.();
      cleanupListenersRef.current = null;
    };
  }, []);

  // Keep bubble clamped inside viewport on orientation / resize / mobile keyboard shifts
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleResize = () => {
      setPosition((prev) => clampPosition(prev));
    };
    window.addEventListener('resize', handleResize);
    window.visualViewport?.addEventListener('resize', handleResize);
    return () => {
      window.removeEventListener('resize', handleResize);
      window.visualViewport?.removeEventListener('resize', handleResize);
    };
  }, []);

  // Auto-hide while full-bleed Clips view is active so right-rail controls stay unobstructed
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleClipsVisibility = (event: Event) => {
      const detail = (event as CustomEvent<{ active?: boolean }>)?.detail;
      setIsClipsActive(Boolean(detail?.active));
    };
    window.addEventListener(CLIPS_VIEW_VISIBILITY_EVENT, handleClipsVisibility);
    return () => {
      window.removeEventListener(CLIPS_VIEW_VISIBILITY_EVENT, handleClipsVisibility);
    };
  }, []);

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      // Ignore secondary clicks or interactions on the dismiss button
      if (e.button === 2) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-cart-dismiss="true"]')) return;

      // Clean up any stale listeners from an interrupted gesture
      cleanupListenersRef.current?.();
      cleanupListenersRef.current = null;

      suppressNextClickRef.current = false;
      dragRef.current = {
        pointerId: e.pointerId,
        startClientX: e.clientX,
        startClientY: e.clientY,
        originX: position.x,
        originY: position.y,
        hasMoved: false,
      };
      setIsSnapping(false);

      const handleWindowPointerMove = (moveEvent: PointerEvent) => {
        const state = dragRef.current;
        if (state.pointerId !== moveEvent.pointerId) return;

        const dx = moveEvent.clientX - state.startClientX;
        const dy = moveEvent.clientY - state.startClientY;

        if (!state.hasMoved && Math.hypot(dx, dy) >= DRAG_THRESHOLD_PX) {
          state.hasMoved = true;
          setIsDragging(true);
        }

        if (state.hasMoved) {
          const next = clampPosition({
            x: state.originX + dx,
            y: state.originY + dy,
          });
          setPosition(next);
        }
      };

      const finishGesture = (endEvent: PointerEvent) => {
        const state = dragRef.current;
        if (state.pointerId !== endEvent.pointerId) return;

        cleanupListenersRef.current?.();
        cleanupListenersRef.current = null;

        const moved = state.hasMoved;
        const finalRaw = clampPosition({
          x: state.originX + (endEvent.clientX - state.startClientX),
          y: state.originY + (endEvent.clientY - state.startClientY),
        });

        dragRef.current.pointerId = null;
        dragRef.current.hasMoved = false;
        setIsDragging(false);

        // Let the browser's native click event open the cart on a clean tap so
        // CartDrawer's backdrop doesn't mount before the synthesized click fires.
        if (!moved) {
          suppressNextClickRef.current = false;
          return;
        }

        suppressNextClickRef.current = true;
        lastDragEndTimeRef.current = Date.now();

        // Subtle horizontal edge-snapping when parked near left or right side
        const { width } = getViewportSize();
        const maxX = Math.max(EDGE_MARGIN, width - BUBBLE_SIZE - EDGE_MARGIN);
        let snappedX = finalRaw.x;
        if (finalRaw.x <= EDGE_MARGIN + EDGE_SNAP_DISTANCE) {
          snappedX = EDGE_MARGIN;
        } else if (finalRaw.x >= maxX - EDGE_SNAP_DISTANCE) {
          snappedX = maxX;
        }

        const finalPos = clampPosition({ x: snappedX, y: finalRaw.y });
        setIsSnapping(snappedX !== finalRaw.x);
        setPosition(finalPos);
        persistPosition(finalPos, userIdRef.current);
      };

      window.addEventListener('pointermove', handleWindowPointerMove);
      window.addEventListener('pointerup', finishGesture);
      window.addEventListener('pointercancel', finishGesture);

      cleanupListenersRef.current = () => {
        window.removeEventListener('pointermove', handleWindowPointerMove);
        window.removeEventListener('pointerup', finishGesture);
        window.removeEventListener('pointercancel', finishGesture);
      };
    },
    [position.x, position.y]
  );

  const handleClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-cart-dismiss="true"]')) return;

      e.stopPropagation();

      if (
        suppressNextClickRef.current &&
        Date.now() - lastDragEndTimeRef.current < POST_DRAG_CLICK_SUPPRESS_MS
      ) {
        suppressNextClickRef.current = false;
        return;
      }

      suppressNextClickRef.current = false;
      onOpenCart();
    },
    [onOpenCart]
  );

  // Only render when cart has active items and not dismissed, open, or inside Clips view
  if (itemCount <= 0 || isDismissed || isCartOpen || hiddenForClips || isClipsActive) return null;

  const bubbleNode = (
    <div
      role="button"
      tabIndex={0}
      aria-label={`Open shopping cart (${itemCount} item${itemCount === 1 ? '' : 's'})`}
      title="Drag to move • Tap to open cart"
      onPointerDown={handlePointerDown}
      onClick={handleClick}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onOpenCart();
        }
      }}
      style={{
        left: `${position.x}px`,
        top: `${position.y}px`,
        width: `${BUBBLE_SIZE}px`,
        height: `${BUBBLE_SIZE}px`,
        transition: isDragging
          ? 'none'
          : isSnapping
            ? 'left 200ms cubic-bezier(0.22, 1, 0.36, 1), top 200ms cubic-bezier(0.22, 1, 0.36, 1), transform 150ms ease'
            : 'transform 150ms ease',
      }}
      className={`fixed z-[9985] touch-none select-none rounded-full bg-[#0d0f17]/95 backdrop-blur-md border flex items-center justify-center shadow-[0_12px_32px_rgba(0,0,0,0.75)] ${
        isDragging
          ? 'scale-105 border-white/40 cursor-grabbing ring-2 ring-white/15'
          : 'border-white/15 hover:border-white/35 hover:scale-105 active:scale-95 cursor-grab'
      }`}
    >
      {/* Tap-accessible dismiss control on top-left corner */}
      <button
        type="button"
        data-cart-dismiss="true"
        aria-label="Hide floating cart bubble"
        title="Hide floating bubble (cart stays saved)"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          onDismiss();
        }}
        className="absolute -top-1.5 -left-1.5 w-5 h-5 rounded-full bg-[#090a0f] border border-white/15 hover:border-rose-500/80 hover:text-rose-400 text-zinc-400 flex items-center justify-center shadow-md cursor-pointer transition-colors"
      >
        <X className="w-3 h-3" />
      </button>

      {/* Cart Icon */}
      <ShoppingCart className="w-5 h-5 sm:w-6 sm:h-6 text-zinc-100 pointer-events-none" />

      {/* Active Cart Count Badge */}
      <span className="absolute -top-1 -right-1 min-w-[20px] h-5 px-1.5 rounded-full bg-rose-600 border border-[#090a0f] flex items-center justify-center text-[10px] font-mono font-black text-white shadow-lg pointer-events-none tabular-nums">
        {itemCount}
      </span>

      {/* Subtle Saved Indicator Dot on Bottom-Right if user also has saved items */}
      {savedCount > 0 && (
        <span
          title={`${savedCount} saved for later`}
          className="absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full bg-amber-500/95 border-2 border-[#090a0f] pointer-events-none"
        />
      )}
    </div>
  );

  if (typeof document === 'undefined') return bubbleNode;
  return createPortal(bubbleNode, document.body);
};

export default FloatingCartBubble;
